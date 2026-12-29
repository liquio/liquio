import { getTraceId } from '@liquio/back-core';
import type { NextFunction, Request, Response } from 'express';

import { getLog } from './context';
import { INVALID_JSON_BODY_MESSAGE, isInvalidJsonBodyError } from './invalid_json_body';

const HTTP_STATUS_CODE_BAD_REQUEST = 400;

/** Takes over only the malformed JSON error; every other error stays with Express's default handler. */
export function handleInvalidJsonBody(error: unknown, _req: Request, res: Response, next: NextFunction): void {
  if (!isInvalidJsonBodyError(error)) {
    next(error);
    return;
  }

  const traceId = getTraceId();
  getLog().save('http-error', { message: INVALID_JSON_BODY_MESSAGE, status: HTTP_STATUS_CODE_BAD_REQUEST, traceId }, 'error');
  res.status(HTTP_STATUS_CODE_BAD_REQUEST).send({ error: { message: INVALID_JSON_BODY_MESSAGE }, traceId });
}
