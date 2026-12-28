import { getTraceId } from '@liquio/back-core';
import type { Request, Response } from 'express';

import { publicError } from './public_error';
import { getLog } from './context';
import { INVALID_JSON_BODY_MESSAGE, isInvalidJsonBodyError } from './invalid_json_body';

/** The only log entry for a malformed JSON body: nothing taken from the parser error. */
export const logInvalidJsonBody = (traceId: string | undefined) => {
  getLog().save('error', { message: INVALID_JSON_BODY_MESSAGE, status: 400, traceId }, 'error');
};

/**
 * Final error handler. The client gets a generic body with the trace id, whatever the Content-Type.
 * Full details go to the log only.
 */
export const errorHandler = (error: any, req: Request & { traceId?: string }, res: Response, next: Function) => {
  const traceId = req.traceId || getTraceId();

  if (isInvalidJsonBodyError(error)) {
    logInvalidJsonBody(traceId);
    if (res.headersSent) {
      // Express prints the stack of an unhandled error, so hand it a clean one.
      return next(new Error(INVALID_JSON_BODY_MESSAGE));
    }
    res.status(400).send({ error: { message: INVALID_JSON_BODY_MESSAGE, code: 400, traceId } });
    return;
  }

  let status = Number(error?.status ?? error?.statusCode);
  if (!Number.isInteger(status) || status < 400 || status > 599) {
    status = 500;
  }

  getLog().save('error', { error: error?.message, stack: error?.stack, status, traceId }, 'error');

  if (res.headersSent) {
    return next(error);
  }
  res.status(status).send({ error: { message: publicError(error, status), code: status, traceId } });
};
