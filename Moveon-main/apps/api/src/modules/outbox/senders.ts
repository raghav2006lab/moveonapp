export type SendResult = 'SENT' | 'RETRY' | 'FAILED' | 'NOT_CONFIGURED';

export interface OutboxSender {
  /**
   * SENT           the provider accepted the message
   * RETRY          temporary problem, try again later
   * FAILED         permanent problem (bad number, rejected), do not retry
   * NOT_CONFIGURED no provider yet: the message stays queued and is NOT marked sent
   */
  send(to: string, body: string): Promise<SendResult>;
}

export const SMS_SENDER = 'OUTBOX_SMS_SENDER';
export const EMAIL_SENDER = 'OUTBOX_EMAIL_SENDER';
export const PUSH_SENDER = 'OUTBOX_PUSH_SENDER';

/**
 * API SLOTS: SMS, email and push.
 * Write a class that calls the real service (keys from environment variables), then bind it in outbox.module.ts
 * in place of NotConfiguredSender. Until then nothing is sent and nothing is wrongly marked as sent.
 */
export class NotConfiguredSender implements OutboxSender {
  async send(): Promise<SendResult> {
    return 'NOT_CONFIGURED';
  }
}
