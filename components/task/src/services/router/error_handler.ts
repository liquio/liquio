import { getTraceId } from '@liquio/back-core';

import { getErrorStatus, publicError } from '../../lib/public_error';
import { getLog } from '../../lib/context';
import { INVALID_JSON_BODY_MESSAGE, isInvalidJsonBodyError } from '../../lib/invalid_json_body';

/**
 * Global Express error handler.
 * Client gets only a safe message: a public (intentional) error keeps its text, a 5xx gets a generic text,
 * any other 4xx gets only the HTTP status text. The full error and stack go to the log only,
 * except for a body that is not valid JSON: that error quotes the request, so none of it is logged.
 */
export function errorHandler(error: any, _req: any, res: any, _next: any): void {
  const status = getErrorStatus(error) || 500;
  const traceId = getTraceId();
  const isInvalidJson = isInvalidJsonBodyError(error);
  const message = isInvalidJson
    ? INVALID_JSON_BODY_MESSAGE
    : publicError(error, status, typeof error?.message === 'string' ? error.message : undefined);
  const logData = isInvalidJson ? { message, status, traceId } : { message: error?.message, code: error?.code, status, stack: error?.stack, traceId };

  getLog().save('http-response|unhandled-error', logData, 'error');

  if (traceId) {
    res.set?.('X-Trace-Id', traceId);
  }
  res.status(status).send({ error: { message, code: status }, traceId });
}
