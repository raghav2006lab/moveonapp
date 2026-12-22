import { Inject, Injectable, BadRequestException, ConflictException } from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { withTransaction } from '../../db/tx';
import { PlatformFeesService } from '../platform-fees/platform-fees.service';
import { SeatInventoryService } from '../seat-inventory/seat-inventory.service';
import { CashbackService } from '../cashback/cashback.service';
import { RefundsService } from '../refunds/refunds.service';
import { WalletService } from '../wallet/wallet.service';

const STALE_UNPAID_MINUTES = Number(process.env.STALE_UNPAID_MINUTES ?? 15);

@Injectable()
export class BookingsService {
  constructor(
    @Inject(PG_POOL) private pool: Pool,
    private fees: PlatformFeesService,
    private seats: SeatInventoryService,
    private cashback: CashbackService,
    private refunds: RefundsService,
    private wallet: WalletService,
  ) {}

  async dropoff(id: string) {
    return withTransaction(this.pool, async (c) => {
      const result = await c.query(
        `UPDATE bookings SET dropped_at=coalesce(dropped_at,now()),proposal=NULL
        WHERE id=$1 AND booking_status='CONFIRMED' AND pickup_verified_at IS NOT NULL AND payment_status='PENDING'
        RETURNING payable`,
        [id],
      );
      if (!result.rowCount) throw new ConflictException('Verify pickup before ending this trip');
      return { due: Number(result.rows[0].payable) };
    });
  }

  async collect(
    bookingId: string,
    receipt:
      | { method: 'CASH'; actor: string; amount: number }
      | { method: 'UPI'; ref: string; transaction: string; amount: number },
  ) {
    return withTransaction(this.pool, async (c) => {
      const { rows } = await c.query(
        `SELECT b.*,l.publisher_id,l.operator_id,coalesce(l.publisher_id,o.owner_user_id) AS owner,
        p.id as pid,p.method,p.gateway_order_id,p.gateway_payment_id,p.amount
        FROM bookings b JOIN listings l ON l.id=b.listing_id LEFT JOIN bus_operators o ON o.id=l.operator_id
        JOIN payments p ON p.booking_id=b.id AND p.status IN ('PENDING','SUCCESS')
        WHERE b.id=$1 FOR UPDATE OF b,p`,
        [bookingId],
      );
      const b = rows[0];
      if (
        !b ||
        !b.dropped_at ||
        !b.pickup_verified_at ||
        Number(b.amount) !== receipt.amount ||
        Number(b.payable) !== receipt.amount
      )
        throw new ConflictException('Check drop-off and amount');
      const cash = receipt.method === 'CASH';
      if (
        cash
          ? receipt.actor !== b.owner || b.method === 'UPI'
          : b.method !== 'UPI' || receipt.ref !== b.gateway_order_id
      )
        throw new ConflictException('Invalid payment channel or reference');
      const transaction = cash ? 'cash:' + bookingId : 'upi:' + receipt.transaction;
      if (b.booking_status === 'COMPLETED' && b.gateway_payment_id === transaction)
        return { alreadyCompleted: true };
      if (b.booking_status !== 'CONFIRMED' || b.payment_status !== 'PENDING')
        throw new ConflictException('Payment closed');
      await c.query("UPDATE payments SET status='SUCCESS',method=$2,gateway_payment_id=$3 WHERE id=$1", [
        b.pid,
        receipt.method,
        transaction,
      ]);
      if (!cash)
        await c.query(
          `INSERT INTO ledger_entries(ledger,entry_type,amount,booking_id,reference,idempotency_key)
        VALUES ('PAYMENT_COLLECTION','CREDIT',$1,$2,'upi',$3)`,
          [receipt.amount, bookingId, transaction],
        );
      await c.query("UPDATE bookings SET payment_status='SUCCESS' WHERE id=$1", [bookingId]);
      const { platformFee, publisherReceives } = this.fees.onCompletion(
        b.category,
        b.fee_rule_snapshot,
        Number(b.base_amount),
        b.seats_count,
      );
      // Serialize carry-forward per payee. Cash retained by the driver includes any commission due.
      const key = b.operator_id ? 'op:' + b.operator_id : 'user:' + b.publisher_id;
      await c.query('INSERT INTO commission_due VALUES ($1,0) ON CONFLICT DO NOTHING', [key]);
      const before = Number(
        (await c.query('SELECT amount FROM commission_due WHERE payee=$1 FOR UPDATE', [key])).rows[0].amount,
      );
      const retained = cash ? receipt.amount : 0;
      const balance = publisherReceives - retained - before;
      const due = Math.max(0, -balance),
        net = Math.max(0, balance);
      await c.query('UPDATE commission_due SET amount=$2 WHERE payee=$1', [key, due]);
      const status = net ? 'PENDING' : 'ADJUSTED';
      await c.query(
        `UPDATE bookings SET booking_status='COMPLETED',completion_verified=true,completed_at=now(),
        platform_fee=$2,settlement_status=$3 WHERE id=$1`,
        [bookingId, platformFee, status],
      );
      await c.query(
        `INSERT INTO settlements(booking_id,payee_user_id,operator_id,gross,platform_fee,net,status,cash_received,carried_in,carried_out)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [bookingId, b.publisher_id, b.operator_id, b.base_amount, platformFee, net, status, retained, before, due],
      );
      if (retained)
        await c.query(
          `INSERT INTO ledger_entries(ledger,entry_type,amount,user_id,booking_id,reference,idempotency_key)
        VALUES ($1,'DEBIT',$2,$3,$4,'cash-retained',$5)`,
          [
            b.operator_id ? 'OPERATOR_EARNINGS' : 'PUBLISHER_EARNINGS',
            retained,
            b.publisher_id,
            bookingId,
            'cash-' + bookingId,
          ],
        );
      const earningsLedger = b.operator_id ? 'OPERATOR_EARNINGS' : 'PUBLISHER_EARNINGS';
      if (platformFee > 0) {
        await c.query(
          `INSERT INTO ledger_entries (ledger, entry_type, amount, user_id, booking_id, reference, idempotency_key)
           VALUES ('PLATFORM_REVENUE','CREDIT',$1,NULL,$2,'platform-fee',$3)`,
          [platformFee, bookingId, `fee-${bookingId}`],
        );
      }
      if (publisherReceives > 0) {
        await c.query(
          `INSERT INTO ledger_entries (ledger, entry_type, amount, user_id, booking_id, reference, idempotency_key)
           VALUES ($1,'CREDIT',$2,$3,$4,'earnings',$5)`,
          [earningsLedger, publisherReceives, b.publisher_id, bookingId, `earn-${bookingId}`],
        );
      }

      const cb = await this.cashback.creditIfEligible(c, bookingId);
      return { alreadyCompleted: false, platformFee, publisherReceives, net, due, cashback: cb };
    });
  }

  /** After pickup is verified only an admin (dispute handling) can cancel. */
  async cancelBooking(bookingId: string, opts: { actor?: string; allowBoarded?: boolean } = {}) {
    const refundId = await withTransaction(this.pool, async (c) => {
      const { rows } = await c.query(
        `SELECT booking_status, dropped_at,pickup_verified_at FROM bookings WHERE id=$1 FOR UPDATE`,
        [bookingId],
      );
      if (!rows[0]) throw new BadRequestException('Booking not found');
      if (rows[0].booking_status === 'COMPLETED')
        throw new BadRequestException('Completed bookings cannot be cancelled');
      if (rows[0].booking_status === 'CANCELLED') return null; // idempotent
      if (rows[0].dropped_at) throw new ConflictException('Payment due. Contact support');
      if (rows[0].pickup_verified_at && !opts.allowBoarded)
        throw new ConflictException('The journey has started. Contact support to dispute this booking.');
      await c.query(`UPDATE bookings SET booking_status='CANCELLED', cancelled_by=$2,platform_fee=0 WHERE id=$1`, [
        bookingId,
        opts.actor ?? null,
      ]);
      await this.seats.releaseSeats(c, bookingId);
      await this.cashback.reverseForBooking(c, bookingId);
      await this.wallet.restoreInTx(c, bookingId);
      await c.query(`UPDATE payments SET status='FAILED' WHERE booking_id=$1 AND status='PENDING'`, [bookingId]);
      return this.refunds.initiateInTx(c, bookingId, 'Booking cancelled'); // null if nothing was paid
    });
    if (refundId) await this.refunds.dispatchToGateway(refundId);
    return { cancelled: true, refundId };
  }

  /**
   * Cancels unpaid bookings that have held seats/cashback too long (run by a scheduler/SQS job later).
   * Never touches bookings with a successful payment.
   */
  async expireStaleUnpaid(): Promise<number> {
    const { rows } = await this.pool.query(
      `SELECT id FROM bookings WHERE booking_status='REQUESTED' AND payment_status IN ('PENDING','FAILED')
          AND created_at < now() - ($1 || ' minutes')::interval LIMIT 200`,
      [String(STALE_UNPAID_MINUTES)],
    );
    let n = 0;
    for (const r of rows) {
      try {
        await this.cancelBooking(r.id);
        n++;
      } catch {
        /* continue with the rest */
      }
    }
    return n;
  }
}
