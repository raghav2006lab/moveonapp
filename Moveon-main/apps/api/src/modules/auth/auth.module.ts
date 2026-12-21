import { TwoFactorOtp } from './twofactor';
import { Module } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { ConsoleSmsProvider, SMS_PROVIDER } from './sms.provider';
import { JwtAuthGuard, RolesGuard } from './guards';
import { assertJwtConfig } from './jwt';

@Module({
  providers: [AuthService, JwtAuthGuard, RolesGuard, { provide: SMS_PROVIDER, useFactory: () => process.env.TWOFACTOR_API_KEY || !['development','test'].includes(process.env.NODE_ENV ?? '') ? new TwoFactorOtp() : new ConsoleSmsProvider() }],
  controllers: [AuthController],
  exports: [JwtAuthGuard, RolesGuard],
})
export class AuthModule {
  constructor() {
    assertJwtConfig(); // refuse to boot with a missing/weak JWT secret
  }
}
