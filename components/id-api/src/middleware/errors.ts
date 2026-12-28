import { STATUS_CODES } from 'node:http';

import { Express, NextFunction } from 'express';
import { Log, getTraceId } from '@liquio/back-core';

import { GENERIC_ERROR_MESSAGE, HttpError, isPublicError } from '../lib/http_error';
import { INVALID_JSON_BODY_MESSAGE, isInvalidJsonBodyError } from '../lib/invalid_json_body';
import { Request, Response } from '../types';

export function useErrorHandler(express: Express) {
  const log = Log.getInstance();

  // Handle unknown errors. Details go to the log only, the client gets a generic body in any Content-Type.
  // A malformed JSON body is the exception: the parser's error repeats the body, so none of it is logged either.
  function unknownError(error: Error & { status?: number }, req: Request, res: Response, _next: NextFunction): void {
    const traceId = getTraceId();
    const invalidJsonBody = isInvalidJsonBodyError(error);
    const rawStatus = invalidJsonBody ? 400 : error.status;
    const status = Number.isInteger(rawStatus) && rawStatus! >= 400 && rawStatus! < 600 ? rawStatus! : 500;

    // Log before touching the response: it throws if the headers are already sent, and the error must not be lost.
    log.save(
      'error',
      invalidJsonBody ? { message: INVALID_JSON_BODY_MESSAGE, status, traceId } : { error: error.toString(), stack: error.stack, status, traceId },
      'error',
    );

    if (traceId) {
      res.set('X-Trace-Id', String(traceId));
    }

    if (invalidJsonBody) {
      res.status(status).send({ error: INVALID_JSON_BODY_MESSAGE, ...(traceId && { traceId }) });
      return;
    }

    if (error instanceof HttpError && isPublicError(error)) {
      res.status(status).send({ message: error.message });
      return;
    }

    const message = status >= 500 ? GENERIC_ERROR_MESSAGE : (STATUS_CODES[status] ?? 'Bad request');
    res.status(status).send({ error: message, ...(traceId && { traceId }) });
  }

  express.use(unknownError);
}
