import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { randomUUID } from 'crypto';
import { Response, NextFunction } from 'express';
import { AppModule } from './app.module';
import { allowedWebOrigins, ApiExceptionFilter, RequestWithId } from './http-errors';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const logger = new Logger('Http');
  const origins = allowedWebOrigins(process.env.WEB_ORIGIN);
  app.use((request: RequestWithId, response: Response, next: NextFunction) => {
    request.requestId = randomUUID();
    response.setHeader('X-Request-ID', request.requestId);
    next();
  });
  app.enableCors({
    origin(origin: string | undefined, callback: (error: Error | null, allowed?: boolean) => void) {
      const allowed = !origin || origins.includes(origin);
      if (!allowed) logger.warn({ event: 'cors_origin_rejected', origin, allowedOrigins: origins });
      callback(null, allowed);
    },
    exposedHeaders: ['X-Request-ID'],
  });
  app.useGlobalFilters(new ApiExceptionFilter());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.listen(process.env.PORT || 3000);
}
bootstrap().catch((error: unknown) => {
  // Log startup diagnostics without exposing configuration or connection strings.
  const detail = error as { code?: string } | null;
  new Logger('Startup').error({ event: 'api_startup_failed', errorType: error instanceof Error ? error.name : 'UnknownError', code: detail?.code });
  process.exit(1);
});
