import {enableSandbox} from './sandbox';
import { configureRidePreview } from './ride-preview';
import { PG_POOL } from './db/db.module';
import { otpConfigured } from './modules/auth/twofactor';
import 'reflect-metadata';
import { Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppExceptionFilter } from './common/app-exception.filter';
import { DbModule } from './db/db.module';
import { HealthController } from './health.controller';

@Module({ imports: [DbModule], controllers: [HealthController] })
class HealthOnlyModule {}

import { AuthModule } from './modules/auth/auth.module';

@Module({ imports: [DbModule, AuthModule], controllers: [HealthController] })
class OtpPreviewModule {}

import { SearchController } from './modules/listings/listings.controller';
import { SearchService } from './modules/listings/search.service';

@Module({
  imports: [DbModule, AuthModule],
  controllers: [HealthController, SearchController],
  providers: [SearchService],
})
class SearchPreviewModule {}

async function bootstrap() {
  // First deployment can verify PostgreSQL without exposing development providers.
  const restricted = process.env.MOVEON_HEALTH_ONLY === 'true';
  const preview = restricted && !!process.env.MOVEON_OTP_TEST_PHONE && otpConfigured();
  const search = preview && process.env.MOVEON_SEARCH_PREVIEW === 'true';
  const testers = process.env.MOVEON_UAT_DRIVER_PHONE?.trim() ? configureRidePreview(process.env) : undefined;
  if (testers) {
    enableSandbox();
    Logger.warn('Isolated ride preview. Indian mobile OTP required. QR preview only.');
  } else if (search) {
    Logger.warn('Restricted search preview. Test phone login and ride search only.');
  } else if (preview) {
    Logger.warn('Restricted OTP preview. Only health checks and test phone login are enabled.');
  } else if (restricted) {
    Logger.warn('Health checks only. Business endpoints and background workers are disabled.');
  }
  HealthController.mode = testers ? 'ride-preview' : search ? 'search-preview' : preview ? 'otp-preview' : restricted ? 'health-only' : 'full';
  const root = testers ? (await import('./ride-preview.module')).RidePreviewModule : search ? SearchPreviewModule : preview ? OtpPreviewModule : restricted ? HealthOnlyModule : (await import('./app.module')).AppModule;
  const app = await NestFactory.create(root, { rawBody: true });
  if (testers) {
    const check=await app.get(PG_POOL).query("SELECT current_database() AS db, EXISTS(SELECT FROM schema_migrations WHERE name='018_instant_trial.sql') AS ready");
    if(check.rows[0]?.db!=='moveon_uat'||!check.rows[0].ready) throw Error('Expected migrated MoveOn UAT');
  }
  app.useGlobalFilters(new AppExceptionFilter());
  app.enableCors({ origin: process.env.ADMIN_ORIGIN || process.env.NODE_ENV !== 'production' });
  await app.listen(Number(process.env.PORT ?? 3000), '0.0.0.0');
  if (!testers && restricted && process.env.MOVEON_CHECK_PROVIDERS === "true") {
    void import("./provider-check").then(m => m.checkProviders()).then(result => Logger.log(result))
      .catch(() => Logger.warn("MoveOn checks unavailable"));
  }
}
bootstrap();
