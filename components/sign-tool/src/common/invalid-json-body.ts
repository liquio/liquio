// Copied in every back-end component that parses JSON; keep the copies identical.
export const INVALID_JSON_BODY_MESSAGE = 'Invalid JSON body';

/** The parser's error carries the raw request, so callers must not log or return any part of it. */
export function isInvalidJsonBodyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'type' in error && error.type === 'entity.parse.failed';
}
