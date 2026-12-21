import { ServiceUnavailableException } from '@nestjs/common';
import type { OutboxSender, SendResult } from './senders';

export function otpConfigured() {
  return !!(process.env.FAST2SMS_API_KEY && process.env.FAST2SMS_SENDER_ID && process.env.FAST2SMS_OTP_MESSAGE_ID);
}

// Only DLT-approved templates. Never retry via a different, potentially costlier route.
async function submit(to:string, message:string|undefined, values:string[]):Promise<SendResult> {
  const {FAST2SMS_API_KEY:key,FAST2SMS_SENDER_ID:sender}=process.env;
  if (!key || !sender || !message) return 'NOT_CONFIGURED';
  const mobile = /^(?:\+?91)?([6-9]\d{9})$/.exec(to)?.[1];
  if (!mobile || values.some(v=>!v || /[|\r\n]/.test(v))) return 'FAILED';
  try {
    const response = await fetch('https://www.fast2sms.com/dev/bulkV2',{
      method:'POST',signal:AbortSignal.timeout(8000),
      headers:{authorization:key,'Content-Type':'application/json'},
      body:JSON.stringify({route:'dlt',sender_id:sender,message,numbers:mobile,variables_values:values.join('|')}),
    });
    if (response.status===429 || response.status>=500) return 'RETRY';
    if (!response.ok) return 'FAILED';
    const data=await response.json() as {return?:boolean};
    return data?.return === true ? 'SENT' : 'FAILED';
  } catch { return 'RETRY'; }
}

export class Fast2SmsOtp {
  async send(phone:string, code:string) {
    if (!/^\d{6}$/.test(code) || await submit(phone,process.env.FAST2SMS_OTP_MESSAGE_ID,[code])!=='SENT')
      throw new ServiceUnavailableException('SMS verification unavailable');
  }
}

export class Fast2SmsSender implements OutboxSender {
  async send(to:string, body:string):Promise<SendResult> {
    const sos=/^([^|\r\n]+) triggered an SOS on MoveOn\.(?: Last location: https:\/\/maps\.google\.com\/\?q=(-?[\d.]+,-?[\d.]+))? Please contact them now\.$/.exec(body);
    if (!sos) return 'FAILED';
    const name=sos[1].slice(0,30);
    return sos[2] ? submit(to,process.env.FAST2SMS_SOS_LOCATION_MESSAGE_ID,[name,sos[2]])
      : submit(to,process.env.FAST2SMS_SOS_MESSAGE_ID,[name]);
  }
}
