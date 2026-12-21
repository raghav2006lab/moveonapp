import { ServiceUnavailableException, HttpException } from '@nestjs/common';

const unavailable = () => new ServiceUnavailableException('Phone verification unavailable');
const isSid = (s: unknown) => typeof s === 'string' && /^VE[0-9a-f]{32}$/i.test(s);

async function post(action: string, params: Record<string,string>) {
  const { TWILIO_ACCOUNT_SID: account, TWILIO_AUTH_TOKEN: token, TWILIO_VERIFY_SERVICE_SID: service } = process.env;
  if (!account || !/^AC[0-9a-f]{32}$/i.test(account) || !token || !service || !/^VA[0-9a-f]{32}$/i.test(service))
    throw unavailable();
  const res = await fetch('https://verify.twilio.com/v2/Services/' + service + '/' + action, {
    method: 'POST', signal: AbortSignal.timeout(8000),
    headers: { Authorization: 'Basic ' + Buffer.from(account + ':' + token).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  }).catch(() => { throw unavailable(); });
  if (res.status === 429) throw new HttpException('Please try again later',429);
  if (action === 'VerificationCheck' && res.status === 404) return null;
  if (!res.ok) throw unavailable();
  return await res.json().catch(() => { throw unavailable(); }) as {status:string;sid:string;to:string};
}

export async function startVerify(phone:string) {
  const result = await post('Verifications', {To:phone,Channel:'sms'});
  if (result?.status !== 'pending' || !isSid(result.sid) || result.to !== phone) throw unavailable();
  return result.sid;
}

export async function checkVerify(phone:string, sid:string, code:string) {
  if (!isSid(sid)) return false;
  const result = await post('VerificationCheck', {VerificationSid:sid, Code:code});
  return result?.status === 'approved' && result.sid === sid && result.to === phone;
}
