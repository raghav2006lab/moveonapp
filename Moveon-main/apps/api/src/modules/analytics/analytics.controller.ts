import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard, RolesGuard, Roles } from '../auth/guards';
import { AnalyticsService } from './analytics.service';

@Controller('admin/analytics')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class AnalyticsController {
  constructor(private a: AnalyticsService) {}

  /** GET /admin/analytics/overview?days=30 */
  @Get('overview') overview(@Query('days') days?: string) { return this.a.overview(days); }
}
