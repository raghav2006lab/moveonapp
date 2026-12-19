import { Injectable, Logger } from '@nestjs/common';

/** Replace with a real SMS gateway (DLT-registered templates in India). */
export interface SmsProvider { send(phone: string, message: string): Promise<void> }

@Injectable()
export class ConsoleSmsProvider implements SmsProvider {
  private log = new Logger('SMS');
  async send(phone: string, message: string) {
    // Dev only. Never log OTPs in production.
    if (process.env.NODE_ENV !== 'production') this.log.log(`to ${phone}: ${message}`);
  }
}

export const SMS_PROVIDER = 'SMS_PROVIDER';
