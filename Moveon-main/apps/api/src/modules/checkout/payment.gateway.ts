import { createHmac, timingSafeEqual } from 'crypto';
import { UnauthorizedException, BadRequestException } from '@nestjs/common';

// Contract for a trusted acquiring-bank adapter. Never accept a client UTR as proof.
export function verifyReceipt(raw: Buffer, signature: string) {
  const key = process.env.PAYMENT_WEBHOOK_SECRET;
  if (
    !key ||
    key.length < 32 ||
    !raw ||
    !/^[a-f0-9]{64}$/.test(signature) ||
    !timingSafeEqual(createHmac('sha256', key).update(raw).digest(), Buffer.from(signature, 'hex'))
  )
    throw new UnauthorizedException();
  const event = JSON.parse(raw.toString());
  if (
    !event ||
    event.status !== 'SUCCESS' ||
    event.currency !== 'INR' ||
    !Number.isSafeInteger(event.amount) ||
    event.amount <= 0 ||
    !event.vpa ||
    event.vpa !== process.env.UPI_MERCHANT_VPA ||
    typeof event.transaction !== 'string' ||
    !/^[a-zA-Z0-9_-]{6,100}$/.test(event.transaction) ||
    typeof event.ref !== 'string' ||
    !/^[a-f0-9]{32}$/.test(event.ref)
  )
    throw new BadRequestException('Invalid receipt');
  return { method: 'UPI' as const, ref: event.ref, amount: event.amount, transaction: event.transaction };
}
