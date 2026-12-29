import { randomUUID } from 'crypto';

import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import type { Request, Response } from 'express';

import { INVALID_JSON_BODY_MESSAGE, isInvalidJsonBodyError } from '@common/invalid-json-body';
import { LoggerService } from '@components/observability/logger.service';
import { ObservabilityModule } from '@components/observability/observability.module';

interface ExceptionResponse {
  statusCode: number;
  message: string;
  error: string;
}

@Catch()
export class GlobalExceptionFilter<T> implements ExceptionFilter {
  constructor(private readonly logger: LoggerService) {}

  catch(exception: T, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const statusCode = this.getStatusCode<T>(exception);
    let message: string;

    // Nest wraps the body parser's error, whose message quotes the request body, as the exception's cause.
    if (exception instanceof HttpException && isInvalidJsonBodyError(exception.cause)) {
      message = `${exception.name}: ${INVALID_JSON_BODY_MESSAGE}`;
      this.logInvalidJsonBody(request, statusCode);
    } else {
      message = this.getErrorMessage<T>(exception);
    }

    response.status(statusCode).json({
      data: {
        result: {
          statusCode,
          timestamp: new Date().toISOString(),
          path: request.url,
        },
        message,
      },
    });
  }

  private logInvalidJsonBody(request: Request, status: number) {
    // The body is parsed before the trace middleware runs, so the trace context is set up here.
    const traceId = (request.headers['x-trace-id'] as string) || randomUUID();

    ObservabilityModule.getAlsInstance().run({ traceId }, () => {
      this.logger.error('http-error', { message: INVALID_JSON_BODY_MESSAGE, status, traceId });
    });
  }

  private getErrorMessage<T>(exception: T) {
    if (exception instanceof HttpException) {
      const errorResponse = exception.getResponse();
      const errorMessage = (errorResponse as ExceptionResponse).message || exception.message;

      return `${exception.name}: ${errorMessage}`;
    }

    if (exception instanceof Error) {
      const errorName = exception.name || 'Error';
      const errorMessage = exception.message || 'Unknown error';
      return `${errorName}: ${errorMessage}`;
    }

    return 'Internal Server Error';
  }

  private getStatusCode<T>(exception: T) {
    if (exception instanceof HttpException) {
      return exception.getStatus();
    }

    return HttpStatus.INTERNAL_SERVER_ERROR;
  }
}
