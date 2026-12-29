import { getTraceId } from '@liquio/back-core';

import { getLog } from './context';
import { INVALID_JSON_BODY_MESSAGE, isInvalidJsonBodyError } from './invalid_json_body';
import { publicError } from './public_error';

/**
 * Final error handler. The client gets a generic body with the trace id, whatever the Content-Type.
 * Full details go to the log only, except for a malformed JSON body: nothing from the parser's error is logged.
 */
export const errorHandler = (error: any, req: any, res: any, next: (error?: any) => void) => {
  const traceId = req.traceId || getTraceId();
  let status = Number(error?.status ?? error?.statusCode);
  if (!Number.isInteger(status) || status < 400 || status > 599) {
    status = 500;
  }

  const isInvalidJson = isInvalidJsonBodyError(error);
  const details = isInvalidJson ? { message: INVALID_JSON_BODY_MESSAGE } : { error: error?.message, stack: error?.stack };
  getLog().save('error', { ...details, status, traceId }, 'error');

  if (res.headersSent) {
    return next(error);
  }
  const message = isInvalidJson ? INVALID_JSON_BODY_MESSAGE : publicError(error, status);
  res.status(status).send({ error: { message, code: status, traceId } });
};
