export type PaymentOutcome = 'PAID' | 'FAILED' | 'CANCELLED' | 'NOT_CONFIGURED';

export interface PaymentRequest {
  bookingId: string;
  orderId: string;
  amountPaise: number;
}

export interface PaymentLauncher {
  pay(req: PaymentRequest): Promise<PaymentOutcome>;
}

/**
 * API SLOT: payment gateway.
 * Write a launcher that opens the gateway's payment screen for `orderId` (UPI, cards, net banking) and returns the outcome.
 * PAID only means the gateway app finished. The server confirms the money through its own signed callback,
 * and the booking screen waits for that. Never mark a booking as paid from the phone.
 */
export const paymentLauncher: PaymentLauncher = {
  async pay() {
    return 'NOT_CONFIGURED';
  },
};
