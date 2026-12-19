import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { AppExceptionFilter } from './common/app-exception.filter';

async function bootstrap() {
  // rawBody is required to verify payment-gateway webhook signatures.
  const app = await NestFactory.create(AppModule, { rawBody: true });
  app.useGlobalFilters(new AppExceptionFilter());
  app.enableCors({ origin: process.env.ADMIN_ORIGIN || process.env.NODE_ENV !== 'production' });
  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
