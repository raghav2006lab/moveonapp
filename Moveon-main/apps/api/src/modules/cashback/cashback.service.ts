import { Injectable } from '@nestjs/common';
import { PoolClient } from 'pg';
import { evaluateCashback, DEFAULT_CAMPAIGN } from '@moveon/shared';

@Injectable()
export class CashbackService {
  /**
   * Called ONLY after a booking is COMPLETED and completion verified and payment SUCCESS.
   * Credits ₹100 once per user. The UNIQUE(user_id, campaign_id) index is the final guard
   * against duplicates even under concurrent calls.
   */
  async creditIfEligible(c: PoolClient, bookingId: string): Promise<{ credited: boolean; reason: string }> {
    const { rows: b } = await c.query(
      `SELECT b.*, u.flagged_duplicate, l.publisher_id
         FROM bookings b JOIN users u ON u.id = b.passenger_id
         JOIN listings l ON l.id = b.listing_id
        WHERE b.id = $1 FOR UPDATE OF b`,
      [bookingId],
    );
    const booking = b[0];
    if (!booking) return { credited: false, reason: 'Booking not found' };

    const { rows: camp } = await c.query(`SELECT * FROM cashback_campaigns WHERE enabled = TRUE ORDER BY id LIMIT 1`);
    const campaign = camp[0];
    if (!campaign) return { credited: false, reason: 'No active campaign' };

    const { rows: prior } = await c.query(
      `SELECT 1 FROM cashback_grants WHERE user_id = $1 AND campaign_id = $2`,
      [booking.passenger_id, campaign.id],
    );

    const result = evaluateCashback(
      {
        ...DEFAULT_CAMPAIGN,
        enabled: campaign.enabled,
        rewardAmount: Number(campaign.reward_amount),
        minBookingValue: Number(campaign.min_booking_value),
        eligibleCategories: campaign.eligible_categories,
        budgetRemaining: campaign.budget_total === null ? null : Number(campaign.budget_total) - Number(campaign.budget_used),
      },
      { hasEverBeenGranted: prior.length > 0, flaggedDuplicateAccount: booking.flagged_duplicate },
      {
        category: booking.category,
        amount: Number(booking.base_amount),
        paymentStatus: booking.payment_status,
        bookingStatus: booking.booking_status,
        completionVerified: booking.completion_verified,
        flaggedFraud: false,
        selfBooking: booking.publisher_id === booking.passenger_id,
      },
    );
    if (result.status !== 'EARNED') return { credited: false, reason: result.reason };

    const amount = Number(campaign.reward_amount);
    const ins = await c.query(
      `INSERT INTO cashback_grants (user_id, campaign_id, qualifying_booking_id, status, amount, earned_at)
       VALUES ($1,$2,$3,'EARNED',$4, now()) ON CONFLICT (user_id, campaign_id) DO NOTHING RETURNING id`,
      [booking.passenger_id, campaign.id, bookingId, amount],
    );
    if (ins.rowCount === 0) return { credited: false, reason: 'Already granted' };

    // Marketing expense (platform-funded) and user wallet credit, tracked separately from ride revenue.
    await c.query(
      `INSERT INTO ledger_entries (ledger, entry_type, amount, user_id, booking_id, reference, idempotency_key)
       VALUES ('CASHBACK_EXPENSE','DEBIT',$1,$2,$3,'welcome-cashback',$4),
              ('WALLET','CREDIT',$1,$2,$3,'welcome-cashback',$5)`,
      [amount, booking.passenger_id, bookingId, `cb-exp-${ins.rows[0].id}`, `cb-wal-${ins.rows[0].id}`],
    );
    await c.query(`UPDATE cashback_campaigns SET budget_used = budget_used + $1 WHERE id = $2`, [amount, campaign.id]);
    await c.query(
      `INSERT INTO notifications (user_id, kind, title, body) VALUES ($1,'CASHBACK_EARNED','₹100 cashback earned','Your welcome cashback is now in your wallet.')`,
      [booking.passenger_id],
    );
    return { credited: true, reason: 'Credited' };
  }

  /** If the qualifying booking is later refunded or found fraudulent, reverse the grant. */
  async reverseForBooking(c: PoolClient, bookingId: string): Promise<void> {
    const { rows } = await c.query(
      `UPDATE cashback_grants SET status='REVERSED' WHERE qualifying_booking_id=$1 AND status='EARNED' RETURNING id, user_id, amount`,
      [bookingId],
    );
    for (const g of rows) {
      await c.query(
        `INSERT INTO ledger_entries (ledger, entry_type, amount, user_id, booking_id, reference, idempotency_key)
         VALUES ('WALLET','DEBIT',$1,$2,$3,'cashback-reversed',$4)`,
        [g.amount, g.user_id, bookingId, `cb-rev-${g.id}`],
      );
    }
  }
}
