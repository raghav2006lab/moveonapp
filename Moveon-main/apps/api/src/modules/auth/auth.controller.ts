import { Body, Get, Controller, Post, Req } from '@nestjs/common';
import { AuthService } from './auth.service';

interface Req0 { headers: Record<string, string | string[] | undefined>; socket?: { remoteAddress?: string } }

/**
 * Client IP for rate limiting. X-Forwarded-For is trusted ONLY when TRUST_PROXY=true (i.e. a proxy you control sets it);
 * the last entry is the one our own proxy appended. Otherwise the socket address is used.
 */
function clientIp(req: Req0): string | null {
  if (process.env.TRUST_PROXY === 'true') {
    const x = req.headers['x-forwarded-for'];
    const v = Array.isArray(x) ? x.join(',') : x;
    const last = v?.split(',').map((s) => s.trim()).filter(Boolean).pop();
    if (last) return last.slice(0, 45);
  }
  return req.socket?.remoteAddress?.slice(0, 45) ?? null;
}

@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  @Get('google/config')
  config(){return {webClientId:process.env.GOOGLE_WEB_CLIENT_ID||null};}

  @Post('google')
  google(@Body() b:{idToken:string}){return this.auth.google(b?.idToken);}

  @Post('otp/request')
  request(@Body() b: { phone: string }, @Req() req: Req0) { return this.auth.requestOtp(b?.phone, clientIp(req)); }

  @Post('otp/verify')
  verify(@Body() b: { phone: string; code: string; googleToken?:string }) { return this.auth.verifyOtp(b?.phone, b?.code,b?.googleToken); }
}
