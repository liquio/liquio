import { CustomValidator, ParamSchema, Schema, checkSchema } from 'express-validator';

import { Rule, isNullable, isOneOf, isPlainObject, isSafeObjectPath } from './rules';
import { Validator } from './validator';

const LINK_TYPES = ['simple', 'openStack', 'filestorage', 'external'];
const CONTROL_CHARS_REGEXP = /[\u0000-\u001f\u007f]/;
const FORMAT_REGEXP = /^[A-Za-z0-9]{1,16}$/;
// Links are public and the hash is their only protection, so a short one would be guessable.
const DEFINED_HASH_REGEXP = /^[A-Za-z0-9._~-]{32,255}$/;
const HASH_MAX_LENGTH = 255;

// Only length and control characters are checked: already issued links may hold any text.
const isHash: Rule = (value) =>
  typeof value === 'string' && value !== '' && Array.from(value).length <= HASH_MAX_LENGTH && !CONTROL_CHARS_REGEXP.test(value);

const isFormat: Rule = (value) => typeof value === 'string' && FORMAT_REGEXP.test(value);

const FILE_OPTIONS_SCHEMA: Schema = {
  fileId: { in: ['body'], isString: { bail: true }, isUUID: { options: 'loose' } },
};

const isFilestorageOptions = async (options: object): Promise<boolean> => {
  const results = await checkSchema(FILE_OPTIONS_SCHEMA).run({ body: options });
  return results.every((result) => result.isEmpty());
};

// Checked as part of `options`: a separate `options.fileId` field would add that key to every link's options.
const hasValidOptions = async (value: unknown, type: unknown): Promise<boolean> => {
  if (!isPlainObject(value)) return false;
  switch (type) {
    case 'filestorage':
      return isFilestorageOptions(value);
    case 'external':
      return isPlainObject(value.filter);
    case 'openStack':
      return isSafeObjectPath(value.fileName);
    default:
      return true;
  }
};

// An async validator fails only by rejecting.
const isLinkOptions: CustomValidator = async (value: unknown, { req }) => {
  if (!(await hasValidOptions(value, req.body?.type))) throw new Error();
  return true;
};

const HASH_SCHEMA: Schema = {
  hash: { in: ['params'], custom: { options: isHash }, errorMessage: 'Wrong URL.' },
};

const PASSED_QUERY: ParamSchema = { in: ['query'], optional: true };

const formatField = (errorMessage: string): ParamSchema => ({
  in: ['query'],
  optional: { options: { values: 'falsy' } },
  custom: { options: isFormat },
  errorMessage,
});

export class LinkValidator extends Validator {
  static singleton: LinkValidator;

  constructor(validationConfig: object) {
    super(validationConfig);

    if (!LinkValidator.singleton) {
      LinkValidator.singleton = this;
    }
    return LinkValidator.singleton;
  }

  open() {
    return checkSchema({
      ...HASH_SCHEMA,
      response_type: PASSED_QUERY,
      show_in_browser: PASSED_QUERY,
      convert: PASSED_QUERY,
      source_format: formatField('Invalid source_format.'),
      target_format: formatField('Invalid target_format.'),
    });
  }

  getTemplate() {
    return checkSchema({ ...HASH_SCHEMA, response_type: PASSED_QUERY });
  }

  create() {
    return checkSchema({
      qr: PASSED_QUERY,
      type: { in: ['body'], custom: { options: isOneOf(LINK_TYPES) }, errorMessage: 'Provider not found for this type.' },
      options: { in: ['body'], custom: { options: isLinkOptions }, errorMessage: 'Invalid provider options.' },
      small: {
        in: ['body'],
        optional: true,
        custom: { options: isNullable((value) => typeof value === 'boolean') },
        errorMessage: 'Invalid small.',
      },
      definedHash: {
        in: ['body'],
        optional: { options: { values: 'falsy' } },
        custom: { options: (value: unknown) => typeof value === 'string' && DEFINED_HASH_REGEXP.test(value) },
        errorMessage: 'Invalid definedHash.',
      },
    });
  }
}
