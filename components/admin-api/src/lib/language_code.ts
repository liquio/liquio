import { PublicError } from './public_error';

const LANGUAGE_CODE_PATTERN = /^[a-z]{2}$/;
// The rejected value comes from a client's file and ends up in a pop-up.
const MAX_REPORTED_CODE_LENGTH = 20;

export const isLanguageCode = (code: unknown): boolean => typeof code === 'string' && LANGUAGE_CODE_PATTERN.test(code);

export const assertLanguageCode = (code: unknown): void => {
  if (isLanguageCode(code)) {
    return;
  }

  const reportedCode = typeof code === 'string' ? code : String(JSON.stringify(code));
  throw new PublicError(`Language code must be two lowercase letters: ${reportedCode.slice(0, MAX_REPORTED_CODE_LENGTH)}`, 422);
};
