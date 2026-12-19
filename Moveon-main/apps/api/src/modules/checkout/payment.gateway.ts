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
