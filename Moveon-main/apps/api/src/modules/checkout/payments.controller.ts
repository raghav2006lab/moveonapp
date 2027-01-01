import {sandbox,sandboxQR} from '../../sandbox';
import { randomUUID } from 'crypto';
import {
  Controller,
  Post,
  Get,
  Req,
  Headers,
  Inject,
  UseGuards,
  Param,
  Body,
  ConflictException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../../db/db.module';
import { withTransaction } from '../../db/tx';
import { BookingsService } from '../bookings/bookings.service';
import { CurrentUser, JwtAuthGuard, RolesGuard, Roles } from '../auth/guards';
import { JwtPayload } from '../auth/jwt';
import { verifyReceipt } from './payment.gateway';

@Controller('payments')
export class PaymentsController {
  constructor(
    @Inject(PG_POOL) private pool: Pool,
    private bookings: BookingsService,
  ) {}
  @Post('receipt')
  async receipt(@Req() req: { rawBody: Buffer }, @Headers('x-moveon-signature') sig: string) {
    if(sandbox)throw new ForbiddenException('Test QR only');
    const receipt = verifyReceipt(req.rawBody, sig);
    const id = (await this.pool.query('SELECT booking_id FROM payments WHERE gateway_order_id=$1', [receipt.ref]))
      .rows[0]?.booking_id;
    if (!id) throw new BadRequestException();
    return this.bookings.collect(id, receipt);
  }

  @Get('reports')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  async reports() {
    return (await this.pool.query('SELECT * FROM ride_reports WHERE fine IS NULL ORDER BY created_at LIMIT 100'))
      .rows;
  }

  @Post(':id/review')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  async review(@Param('id') id: string, @CurrentUser() u: JwtPayload, @Body() data: any) {
    if (
      ![0, 2000, 3000].includes(data?.fine) ||
      typeof data.decision !== 'string' ||
      data.decision.trim().length < 5
    )
      throw new BadRequestException();
    return withTransaction(this.pool, async (c) => {
      const r = await c.query(
        `UPDATE ride_reports SET fine=$2,decision=$3,reviewed_by=$4 WHERE booking_id=$1 AND fine IS NULL AND $4 NOT IN (subject,reporter) RETURNING subject`,
        [id, data.fine, data.decision, u.sub],
      );
      if (!r.rowCount) throw new ConflictException();
      await c.query(
        "INSERT INTO notifications(user_id,kind,title,body) VALUES($1,'REVIEW','Ride report decision',$2)",
        [r.rows[0].subject, '₹' + data.fine / 100 + ' · ' + data.decision + ' · Contact support to appeal'],
      );
      return { fine: data.fine };
    });
  }

  @Post(':id/:action')
  @UseGuards(JwtAuthGuard)
  async manage(
    @Param('id') id: string,
    @Param('action') action: string,
    @CurrentUser() u: JwtPayload,
    @Body() data: any,
  ) {
    if(sandbox&&['cash','upi'].includes(action))throw new ForbiddenException('Test QR only');
    if (action === 'cash')
      return this.bookings.collect(id, { method: 'CASH', actor: u.sub, amount: data?.amount });
    return withTransaction(this.pool, async (c) => {
      const b = (
        await c.query(
          `SELECT b.*,coalesce(l.publisher_id,o.owner_user_id) AS owner,l.departs_at,
 p.gateway_order_id AS ref,p.method,r.fine,r.reason,r.decision FROM bookings b JOIN listings l ON l.id=b.listing_id
 LEFT JOIN bus_operators o ON o.id=l.operator_id LEFT JOIN ride_reports r ON r.booking_id=b.id
 LEFT JOIN payments p ON p.booking_id=b.id AND p.status IN ('PENDING','SUCCESS')
 WHERE b.id=$1 FOR UPDATE OF b`,
          [id],
        )
      ).rows[0];
      if (!b || ![b.owner, b.passenger_id].includes(u.sub)) throw new ForbiddenException();
      const driver = u.sub === b.owner,
        active = b.booking_status === 'CONFIRMED',
        amount = Number(b.payable);
      const vpa = process.env.UPI_MERCHANT_VPA;
      const enabled =
        vpa && /^[a-z0-9._-]+@[a-z0-9.-]+$/i.test(vpa) && (process.env.PAYMENT_WEBHOOK_SECRET?.length ?? 0) >= 32;
      if (action === 'report') {
        const missing = active && !b.pickup_verified_at && Date.now() >= new Date(b.departs_at).getTime() + 600000;
        const cancelled = !driver && b.booking_status === 'CANCELLED' && b.cancelled_by === b.owner;
        if (
          !(missing || cancelled) ||
          typeof data?.note !== 'string' ||
          data.note.trim().length < 5 ||
          data.note.length > 500 ||
          b.reason
        )
          throw new ConflictException('Report unavailable. Allow 10 minutes after departure and include details.');
        await c.query('INSERT INTO ride_reports(booking_id,reporter,subject,reason,note) VALUES($1,$2,$3,$4,$5)', [
          id,
          u.sub,
          driver ? b.passenger_id : b.owner,
          driver ? 'PASSENGER_ABSENT' : cancelled ? 'HOST_CANCELLED' : 'HOST_ABSENT',
          data.note,
        ]);
        return { reported: true };
      }
      if (action === 'status') {
        const uri =
          active && b.dropped_at && enabled && b.method === 'UPI' && b.ref
            ? 'upi://pay?pa=' +
              encodeURIComponent(vpa!) +
              '&pn=MoveOn&tr=' +
              b.ref +
              '&am=' +
              (amount / 100).toFixed(2) +
              '&cu=INR'
            : null;
        return {
          amount,
          proposal: b.proposal,
          stop: b.new_stop,
          ended: !!b.dropped_at,
          boarded: !!b.pickup_verified_at,
          paid: b.payment_status === 'SUCCESS',
          method: b.method,
          enabled: !!enabled,
          uri,
          testOnly:sandbox, qr: sandbox && b.dropped_at ? await sandboxQR(id,amount) : uri ? await require('qrcode').toDataURL(uri, { width: 480 }) : null,
          reason: b.reason,
          fine: b.fine,
          decision: b.decision,
          canReport: !b.pickup_verified_at && (active || b.cancelled_by === b.owner),
        };
      }
      if (!active || !b.pickup_verified_at || b.payment_status !== 'PENDING') throw new ConflictException();
      if (action === 'upi' && enabled && b.dropped_at && !driver) {
        await c.query(
          "UPDATE payments SET method='UPI',gateway_order_id=replace(id::text,'-','') WHERE booking_id=$1 AND status='PENDING'",
          [id],
        );
        return { selected: true };
      }
      if (b.dropped_at) throw new ConflictException();
      if (action === 'offer' && driver && !b.proposal) {
        if (
          !Number.isSafeInteger(data?.extra) ||
          data.extra < 1 ||
          data.extra > 1000000 ||
          typeof data.stop !== 'string' ||
          data.stop.trim().length < 3 ||
          data.stop.length > 120
        )
          throw new BadRequestException('Enter a new destination and extra fare');
        await c.query('UPDATE bookings SET proposal=$2 WHERE id=$1', [
          id,
          JSON.stringify({ stop: data.stop.trim(), extra: data.extra, version: randomUUID() }),
        ]);
      } else if (
        !driver &&
        b.proposal &&
        data?.version === b.proposal.version &&
        ['accept', 'reject'].includes(action)
      ) {
        if (action === 'accept') {
          await c.query(
            'UPDATE bookings SET new_stop=$2,base_amount=base_amount+$3,payable=payable+$3 WHERE id=$1',
            [id, b.proposal.stop, b.proposal.extra],
          );
          await c.query("UPDATE payments SET amount=amount+$2 WHERE booking_id=$1 AND status='PENDING'", [
            id,
            b.proposal.extra,
          ]);
        }
        await c.query(
          "INSERT INTO audit_logs(actor_id,action,entity,entity_id,after) VALUES($1,$2,'booking',$3,$4)",
          [u.sub, 'FARE_' + action, id, JSON.stringify(b.proposal)],
        );
        await c.query('UPDATE bookings SET proposal=NULL WHERE id=$1', [id]);
      } else throw new ConflictException('Refresh this booking');
      return { updated: true };
    });
  }
}
