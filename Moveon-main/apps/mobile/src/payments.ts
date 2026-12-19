export type PaymentOutcome = 'SUBMITTED' | 'FAILED' | 'CANCELLED' | 'NOT_CONFIGURED';
export interface PaymentRequest { bookingId: string; orderId: string; amountPaise: number }

export const paymentLauncher = {
  async pay(req: PaymentRequest): Promise<PaymentOutcome> {
    const key = process.env.EXPO_PUBLIC_RAZORPAY_KEY_ID;
    if (!key?.startsWith(process.env.EXPO_PUBLIC_RAZORPAY_LIVE === 'true' ? 'rzp_live_' : 'rzp_test_') || !req.orderId.startsWith('order_')) return 'NOT_CONFIGURED';
    try {
      // Load only inside native builds with a configured test order.
      const sdk = require('react-native-razorpay');
      const checkout = sdk.default ?? sdk;
      const result = await checkout.open({
        key, order_id: req.orderId, amount: req.amountPaise, currency: 'INR',
        name: 'MoveOn', description: key.startsWith('rzp_test_') ? 'Ride booking (test)' : 'Ride booking', theme: { color: '#4338CA' },
      });
      return result?.razorpay_order_id === req.orderId ? 'SUBMITTED' : 'FAILED';
    } catch (error) {
      return (error as { code?: number })?.code === 2 ? 'CANCELLED' : 'FAILED';
    }
  },
};
