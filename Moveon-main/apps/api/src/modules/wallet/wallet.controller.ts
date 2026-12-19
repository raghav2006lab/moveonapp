import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { WalletService } from './wallet.service';
import { JwtAuthGuard, CurrentUser } from '../auth/guards';
import { JwtPayload } from '../auth/jwt';

@Controller('wallet')
@UseGuards(JwtAuthGuard)
export class WalletController {
  constructor(private wallet: WalletService) {}

  @Get()
  summary(@CurrentUser() u: JwtPayload) { return this.wallet.summary(u.sub); }

  @Get('transactions')
  tx(@CurrentUser() u: JwtPayload, @Query('limit') limit?: string) { return this.wallet.transactions(u.sub, limit ? Number(limit) : 50); }
}
