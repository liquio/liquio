// Copied per component until back-core provides it.
export const INVALID_JSON_BODY_MESSAGE = 'Invalid JSON body';

/** The parser's error carries the raw request, so callers must not log or return any part of it. */
export function isInvalidJsonBodyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'type' in error && error.type === 'entity.parse.failed';
}
