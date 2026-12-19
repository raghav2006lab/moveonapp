export interface PaymentGateway {
  createOrder(p: { amount: number; bookingId: string; paymentId: string }): Promise<{ orderId: string }>;
}

export const PAYMENT_GATEWAY = 'PAYMENT_GATEWAY';

/**
 * Dev stub. Replace with a real marketplace-capable gateway (UPI / cards / net banking)
 * that supports split settlements to publishers/operators. Amounts are in paise.
 */
export class DevPaymentGateway implements PaymentGateway {
  async createOrder(p: { amount: number; bookingId: string; paymentId: string }) {
    return { orderId: `dev_order_${p.paymentId}` };
  }
}

export function gatewayAuth() {
  const key = process.env.RAZORPAY_KEY_ID;
  const secret = process.env.RAZORPAY_KEY_SECRET;
  const live = process.env.RAZORPAY_LIVE === 'true';
  if (!key?.startsWith(live ? 'rzp_live_' : 'rzp_test_') || !secret || !process.env.PAYMENT_WEBHOOK_SECRET)
    throw new Error('Check Razorpay mode, credentials and webhook secret');
  return 'Basic ' + Buffer.from(key + ':' + secret).toString('base64');
}

export class RazorpayGateway implements PaymentGateway {
  async createOrder(p: { amount: number; bookingId: string; paymentId: string }) {
    const res = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { Authorization: gatewayAuth(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: p.amount, currency: 'INR', receipt: p.paymentId, notes: { bookingId: p.bookingId } }),
    });
    if (!res.ok) throw new Error('Order creation failed');
    const order = await res.json() as { id: string; amount: number; currency: string };
    if (!/^order_[a-zA-Z0-9]+$/.test(order.id) || order.amount !== p.amount || order.currency !== 'INR')
      throw new Error('Invalid gateway order');
    return { orderId: order.id };
  }
}
