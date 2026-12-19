/**
 * SLOT: masked calling. Implement with a telephony provider that issues a temporary proxy number so neither party
 * ever sees the other's real phone number (Exotel, Twilio Proxy, Knowlarity, ...). Bind it to CALL_MASKING_PROVIDER
 * in ChatModule and set `supported = true`.
 * Until then the API answers 501 and the app shows in-app chat only. It never fakes a number.
 */
export interface CallMaskingProvider {
  readonly supported: boolean;
  createSession(p: { bookingId: string; callerPhone: string; calleePhone: string; ttlSeconds: number }): Promise<{ providerRef: string; proxyNumber: string; expiresAt: Date }>;
}
export const CALL_MASKING_PROVIDER = 'CALL_MASKING_PROVIDER';

export class DevCallMaskingProvider implements CallMaskingProvider {
  readonly supported = false;
  async createSession(): Promise<never> {
    throw new Error('Masked calling provider not configured');
  }
}
