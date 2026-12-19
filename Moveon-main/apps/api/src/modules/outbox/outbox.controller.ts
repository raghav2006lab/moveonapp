import { Controller, Get, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/guards';
import { OutboxService } from './outbox.service';

@Controller('admin/outbox')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class OutboxController {
  constructor(private o: OutboxService) {}

  /** Message counts by channel and status. No message text or phone numbers are returned. */
  @Get('stats') stats() { return this.o.stats(); }

  /** Runs one batch now (handy before a scheduler exists). */
  @Post('run') run() { return this.o.runOnce(); }
}
