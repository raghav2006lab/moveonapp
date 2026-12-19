import { ServiceUnavailableException } from '@nestjs/common';
import type { OutboxSender, SendResult } from './senders';

export class TwilioSender implements OutboxSender {
  async send(to: string, body: string): Promise<SendResult> {
    const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_MESSAGING_SERVICE_SID: service } = process.env;
    if (!sid || !token || !service) return 'NOT_CONFIGURED';
    try {
      const result = await fetch('https://api.twilio.com/2010-04-01/Accounts/' + encodeURIComponent(sid) + '/Messages.json', {
        method: 'POST', signal: AbortSignal.timeout(8000),
        headers: { Authorization: 'Basic ' + Buffer.from(sid + ':' + token).toString('base64') },
        body: new URLSearchParams({ To: to, Body: body, MessagingServiceSid: service }),
      });
      if (result.status === 429 || result.status >= 500) return 'RETRY';
      if (!result.ok) return 'FAILED';
      const msg = await result.json() as { sid?: string; status?: string };
      return msg.sid && !['failed','undelivered'].includes(msg.status ?? '') ? 'SENT' : 'FAILED';
    } catch { return 'RETRY'; }
  }
}

export class TwilioOtp {
  private sender = new TwilioSender();
  async send(to: string, message: string) {
    if (await this.sender.send(to,message) !== 'SENT') throw new ServiceUnavailableException('SMS unavailable');
  }
}
