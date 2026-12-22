export type Rule = (value: unknown) => boolean;

const UUID_REGEXP = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INTEGER_REGEXP = /^\d{1,16}$/;
const SHORT_TEXT_MAX_LENGTH = 255;

// The type is checked first: the built-in validators run on each array element, so repeated parameters would pass them.
export const isIntBetween =
  (min: number, max: number): Rule =>
  (value) => {
    if (typeof value !== 'number' && !(typeof value === 'string' && INTEGER_REGEXP.test(value))) return false;
    const number = Number(value);
    return Number.isInteger(number) && number >= min && number <= max;
  };

export const isUuid: Rule = (value) => typeof value === 'string' && UUID_REGEXP.test(value);

export const isText: Rule = (value) => typeof value === 'string' && !value.includes('\u0000');

export const isShortText: Rule = (value) => typeof value === 'string' && isText(value) && Array.from(value).length <= SHORT_TEXT_MAX_LENGTH;

export const isNullable =
  (rule: Rule): Rule =>
  (value) =>
    value === null || rule(value);

export const isFlag: Rule = (value) => value === 'true' || value === 'false';

export const isPlainObject: Rule = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
