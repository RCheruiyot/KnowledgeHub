import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Request, Response } from 'express';

export type RequestWithId = Request & { requestId?: string };

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('ApiErrors');

  catch(exception: unknown, host: ArgumentsHost) {
    const context = host.switchToHttp();
    const request = context.getRequest<RequestWithId>();
    const response = context.getResponse<Response>();
    const requestId = request.requestId || randomUUID();
    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    const payload = exception instanceof HttpException ? exception.getResponse() : null;
    const message = typeof payload === 'string' ? payload
      : payload && typeof payload === 'object' && 'message' in payload ? payload.message
      : 'Something went wrong on the server. Please try again.';
    const detail = exception as { code?: string } | null;
    const diagnostic = {
      event: 'request_failed', requestId, method: request.method, path: request.path,
      status, errorType: exception instanceof Error ? exception.name : 'UnknownError',
      code: detail?.code,
    };
    // Avoid raw exception messages, query parameters, and request bodies: they can contain secrets.
    if (status >= 500) {
      const frames = exception instanceof Error ? exception.stack?.split('\n').filter((line) => /^\s+at /.test(line)).join('\n') : undefined;
      this.logger.error(diagnostic, frames);
    } else {
      this.logger.warn(diagnostic);
    }
    response.setHeader('X-Request-ID', requestId);
    response.status(status).json({ statusCode: status, message, requestId });
  }
}

export function allowedWebOrigins(config = 'http://localhost:5173') {
  const origins = new Set<string>();
  for (const value of config.split(',').map((origin) => origin.trim()).filter(Boolean)) {
    const url = new URL(value);
    origins.add(url.origin);
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
      url.hostname = url.hostname === 'localhost' ? '127.0.0.1' : 'localhost';
      origins.add(url.origin);
    }
  }
  return [...origins];
}
