import { ServiceUnavailableException } from '@nestjs/common';
import type { SmsProvider } from './sms.provider';

export function otpConfigured() {
  return !!process.env.TWOFACTOR_API_KEY?.trim();
}

// MoveOn creates and verifies the code. Never log the provider URL: it includes credentials.
export class TwoFactorOtp implements SmsProvider {
  async send(phone: string, code: string): Promise<void> {
    const key = process.env.TWOFACTOR_API_KEY?.trim();
    const unavailable = () => new ServiceUnavailableException('SMS verification unavailable');
    if (!key || !/^[a-zA-Z0-9_-]+$/.test(key) || !/^\+91[6-9]\d{9}$/.test(phone) || !/^\d{6}$/.test(code))
      throw unavailable();

    const path = [key, 'SMS', phone.slice(3), code];
    const template = process.env.TWOFACTOR_OTP_TEMPLATE?.trim();
    if (template) {
      if (template === '.' || template === '..') throw unavailable();
      path.push(template);
    }
    try {
      const response = await fetch('https://2factor.in/API/V1/' + path.map(encodeURIComponent).join('/'), {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
      });
      if(!response.ok){
        console.warn('2Factor SMS HTTP failure',response.status);
        throw unavailable();
      }
      const data = await response.json() as {Status?:string; Details?:string};
      if(data.Status!=='Success'){
        const hint=String(data.Details||'');
        const reason=/balance|credit/i.test(hint)?'balance':/template|dlt|sender/i.test(hint)?'sender/template':/invalid key|api key/i.test(hint)?'key':/limit/i.test(hint)?'rate limit':'delivery';
        console.warn('2Factor rejected SMS request',reason);
      }
      if (data.Status !== 'Success' || typeof data.Details !== 'string' || !data.Details.trim())
        throw unavailable();
    } catch {
      console.warn('2Factor SMS request failed. Check provider balance, delivery logs and approved OTP template. No voice retry requested.');
      // Do not forward provider errors to clients or retry a potentially billable send.
      throw unavailable();
    }
  }
}
