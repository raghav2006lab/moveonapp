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

async function bootstrap() {
  // First deployment can verify PostgreSQL without exposing development providers.
  const restricted = process.env.MOVEON_HEALTH_ONLY === 'true';
  const preview = restricted && !!process.env.MOVEON_OTP_TEST_PHONE && otpConfigured();
  if (preview) {
    Logger.warn('Restricted OTP preview. Only health checks and test phone login are enabled.');
  } else if (restricted) {
    Logger.warn('Health checks only. Business endpoints and background workers are disabled.');
  }
  const root = preview ? OtpPreviewModule : restricted ? HealthOnlyModule : (await import('./app.module')).AppModule;
  const app = await NestFactory.create(root, { rawBody: true });
  app.useGlobalFilters(new AppExceptionFilter());
  app.enableCors({ origin: process.env.ADMIN_ORIGIN || process.env.NODE_ENV !== 'production' });
  await app.listen(Number(process.env.PORT ?? 3000), '0.0.0.0');
  if (restricted && process.env.MOVEON_CHECK_PROVIDERS === "true") {
    void import("./provider-check").then(m => m.checkProviders()).then(result => Logger.log(result))
      .catch(() => Logger.warn("MoveOn checks unavailable"));
  }
}
bootstrap();
