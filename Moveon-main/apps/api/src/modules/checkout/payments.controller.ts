import { BadRequestException, Controller, Headers, HttpCode, Inject, Logger, Post, RawBodyRequest, Req, UnauthorizedException, InternalServerErrorException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import { Pool } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { BookingsService } from '../bookings/bookings.service';
import { RefundsService } from '../refunds/refunds.service';

/**
 * Gateway webhook. Public endpoint, authenticated ONLY by HMAC signature over the raw body.
 * Generic event shape (adapt per gateway):
 *   { event: 'payment.captured' | 'payment.failed' | 'refund.processed', orderId, paymentId?, amount? }
 * Payment success marks payment/seats only. It does NOT complete the trip or credit cashback.
 */
@Controller('payments')
export class PaymentsController {
  private log = new Logger('PaymentsWebhook');
  constructor(@Inject(PG_POOL) private pool: Pool, private bookings: BookingsService, private refunds: RefundsService) {}

  @Post('webhook')
  @HttpCode(200)
  async webhook(@Req() req: RawBodyRequest<any>, @Headers('x-signature') sig?: string) {
    const secret = process.env.PAYMENT_WEBHOOK_SECRET;
    if (!secret) throw new InternalServerErrorException('Webhook not configured');
    const raw: Buffer | undefined = req.rawBody;
    const razor = !!process.env.RAZORPAY_KEY_ID;
    if (razor) sig = req.headers['x-razorpay-signature'];
    if (!raw || typeof sig !== 'string' || !sig) throw new UnauthorizedException();

    const expected = createHmac('sha256', secret).update(raw).digest('hex');
    const a = Buffer.from(expected); const b = Buffer.from(sig);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new UnauthorizedException('Bad signature');

    let evt: { event: string; orderId: string; paymentId?: string; amount?: number };
    try { evt = JSON.parse(raw.toString()); } catch { throw new BadRequestException('Invalid JSON'); }

    if (razor) {
      if (evt.event === 'refund.processed') {
        const refund = JSON.parse(raw.toString()).payload?.refund?.entity;
        if (!refund?.id || !refund.payment_id || refund.status !== 'processed' || refund.currency !== 'INR' || !Number.isSafeInteger(refund.amount))
          throw new BadRequestException('Invalid refund');
        const match = await this.pool.query(
          `SELECT r.payment_id FROM refunds r JOIN payments p ON p.id=r.payment_id
           WHERE r.gateway_refund_id=$1 AND p.gateway_payment_id=$2 AND r.amount=$3`,
          [refund.id,refund.payment_id,refund.amount]);
        if (!match.rows[0]) throw new InternalServerErrorException('Refund pending reconciliation');
        await this.refunds.markRefunded(match.rows[0].payment_id);
        return { ok:true };
      }
      if (evt.event !== 'payment.captured') return { ok: true };
      const entity = JSON.parse(raw.toString()).payload?.payment?.entity;
      if (!entity?.order_id || !entity.id || entity.currency !== 'INR' || entity.status !== 'captured' || !Number.isSafeInteger(entity.amount))
        throw new BadRequestException('Invalid capture');
      evt = { event: evt.event, orderId: entity.order_id, paymentId: entity.id, amount: entity.amount };
    }
    const p = await this.pool.query(`SELECT id, booking_id, amount, status FROM payments WHERE gateway_order_id=$1`, [evt.orderId]);
    const pay = p.rows[0];
    if (!pay) { this.log.warn(`Unknown order ${evt.orderId}`); return { ok: true }; } // ack so gateway stops retrying

    if (evt.event === 'payment.captured') {
      if (!evt.paymentId) throw new BadRequestException('paymentId required');
      if (Number(evt.amount) !== Number(pay.amount)) {
        this.log.error(`Amount mismatch for booking ${pay.booking_id}: expected ${pay.amount}, got ${evt.amount}`);
        throw new BadRequestException('Amount mismatch'); // needs manual review / fraud queue
      }
      await this.bookings.markPaymentSuccess(pay.booking_id, pay.id, evt.paymentId);
    } else if (evt.event === 'payment.failed') {
      if (pay.status === 'PENDING') {
        await this.pool.query(`UPDATE payments SET status='FAILED' WHERE id=$1`, [pay.id]);
        await this.pool.query(`UPDATE bookings SET payment_status='FAILED' WHERE id=$1 AND payment_status='PENDING'`, [pay.booking_id]);
      }
    } else if (evt.event === 'refund.processed') {
      await this.refunds.markRefunded(pay.id);
    }
    return { ok: true };
  }
}
