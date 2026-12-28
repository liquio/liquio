import { randomUUID } from 'crypto';

import { INestApplication } from '@nestjs/common';
import * as bodyParser from 'body-parser';
import type { ErrorRequestHandler } from 'express';

import { LoggerService } from '../observability/logger.service';
import { ObservabilityModule } from '../observability/observability.module';
import { INVALID_JSON_BODY_MESSAGE, isInvalidJsonBodyError } from './invalid-json-body';

// Large enough for base64 encoded signed documents, small enough to bound per-request memory.
export const DEFAULT_ACCEPTED_BODY_SIZE = '10mb';

// Handled right after the parsers: Nest would otherwise put the parser's message, which quotes the body, into the answer.
function invalidJsonBodyHandler(logger: LoggerService): ErrorRequestHandler {
  return (error, req, res, next) => {
    if (!isInvalidJsonBodyError(error)) {
      next(error);
      return;
    }

    // The tracing middleware has not run yet at this point
    const traceId = String(req.headers['x-trace-id'] || randomUUID());
    ObservabilityModule.getAlsInstance().run({ traceId }, () => {
      logger.error('http-error', { message: INVALID_JSON_BODY_MESSAGE, status: 400, traceId });
    });

    res.status(400).json({ message: INVALID_JSON_BODY_MESSAGE, error: 'Bad Request', statusCode: 400 });
  };
}

export function applyBodyLimit(
  app: INestApplication,
  acceptedBodySize?: string,
  logger: LoggerService = new LoggerService(ObservabilityModule.getAlsInstance()),
): string {
  const limit = acceptedBodySize || DEFAULT_ACCEPTED_BODY_SIZE;
  // The parsers stay unwrapped: Nest skips its own 100kb parsers only when it finds them by name
  app.use(bodyParser.json({ limit }));
  app.use(bodyParser.urlencoded({ limit, extended: true }));
  app.use(invalidJsonBodyHandler(logger));
  return limit;
}
