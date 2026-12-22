import { checkSchema, ParamSchema, Schema } from 'express-validator';

import { Helpers } from '../lib/helpers';
import { isFlag, isIntBetween, isNullable, isPlainObject, isShortText, isText, Rule } from './rules';
import { MAX_ID, PAGINATION_SCHEMA, uuidField, Validator } from './validator';

const isString: Rule = (value) => typeof value === 'string';

const isEncodedMeta: Rule = (value) => {
  if (typeof value !== 'string') return false;
  try {
    return isPlainObject(JSON.parse(Buffer.from(value, 'base64').toString('utf8')));
  } catch {
    // The parse error quotes the input, so it is not passed on.
    return false;
  }
};

// Throws the message to show.
const isIdList = (value: unknown): boolean => {
  Helpers.parseIds(value, Number.MAX_SAFE_INTEGER);
  return true;
};

// `isUUID` checks each element as a string, so nested arrays would pass it.
const isStringList: Rule = (value) => Array.isArray(value) && value.every(isString);

const ID_SCHEMA: ParamSchema = uuidField('params', 'Invalid file ID.');

const IDS_SCHEMA: ParamSchema = { in: ['params'], custom: { options: isIdList } };

const flagQuery = (field: string): ParamSchema => ({
  in: ['query'],
  optional: true,
  custom: { options: isFlag },
  errorMessage: `Invalid ${field}.`,
});

const containerIdQuery: ParamSchema = { in: ['query'], custom: { options: isIntBetween(1, MAX_ID) }, errorMessage: 'Invalid container_id.' };

// Duplicates count towards the archive limit, so the list is not normalized here.
const UUID_LIST_SCHEMA: ParamSchema = {
  in: ['body'],
  isArray: { bail: true, errorMessage: 'Files IDs should be an array.' },
  custom: { options: isStringList, bail: true, errorMessage: 'Invalid file ID.' },
  isUUID: { options: 'loose', errorMessage: 'Invalid file ID.' },
};

const UPLOAD_SCHEMA: Schema = {
  container_id: { ...containerIdQuery, optional: true },
  description: { in: ['query'], optional: true, custom: { options: isShortText }, errorMessage: 'Invalid description.' },
  meta: {
    in: ['query'],
    optional: { options: { values: 'falsy' } },
    custom: { options: isEncodedMeta },
    errorMessage: 'Can not parse meta as BASE64 of JSON string.',
  },
};

export class FileValidator extends Validator {
  static singleton: FileValidator;

  constructor(validationConfig: object) {
    super(validationConfig);

    if (!FileValidator.singleton) {
      FileValidator.singleton = this;
    }
    return FileValidator.singleton;
  }

  getAll() {
    return checkSchema({
      ...PAGINATION_SCHEMA,
      name: { in: ['query'], optional: { options: { values: 'falsy' } }, custom: { options: isText }, errorMessage: 'Invalid name.' },
      container_id: { ...containerIdQuery, optional: { options: { values: 'falsy' } }, toInt: true },
    });
  }

  findInfoById() {
    return checkSchema({ id: ID_SCHEMA });
  }

  download() {
    return checkSchema({ id: ID_SCHEMA });
  }

  downloadPreview() {
    return checkSchema({ id: ID_SCHEMA });
  }

  delete() {
    return checkSchema({ id: ID_SCHEMA });
  }

  copy() {
    return checkSchema({ id: ID_SCHEMA });
  }

  getP7sSignatureByFileId() {
    return checkSchema({
      id: ID_SCHEMA,
      as_file: flagQuery('as_file'),
      as_base64: flagQuery('as_base64'),
      not_last_user_id: {
        in: ['query'],
        optional: { options: { values: 'falsy' } },
        custom: { options: isText },
        errorMessage: 'Invalid not_last_user_id.',
      },
    });
  }

  // `name` is cleaned by the controller, so it has no length or content limit here.
  update() {
    return checkSchema({
      id: ID_SCHEMA,
      name: { in: ['body'], optional: true, custom: { options: isString }, errorMessage: 'Name should be a string.' },
      description: { in: ['body'], optional: true, custom: { options: isNullable(isShortText) }, errorMessage: 'Invalid description.' },
      containerId: { in: ['body'], optional: true, custom: { options: isIntBetween(1, MAX_ID) }, errorMessage: 'Invalid containerId.' },
      meta: { in: ['body'], optional: true, custom: { options: isPlainObject }, errorMessage: 'Invalid meta.' },
    });
  }

  upload() {
    return checkSchema({
      name: { in: ['query'], custom: { options: isString }, errorMessage: 'Invalid name.' },
      ...UPLOAD_SCHEMA,
      container_id: containerIdQuery,
      is_set_extension: flagQuery('is_set_extension'),
      with_preview: flagQuery('with_preview'),
    });
  }

  uploadArchive() {
    return checkSchema(UPLOAD_SCHEMA);
  }

  createAsicManifest() {
    return checkSchema({
      ...UPLOAD_SCHEMA,
      filesIds: UUID_LIST_SCHEMA,
      dataObject: { in: ['body'], optional: true, custom: { options: isNullable(isPlainObject) }, errorMessage: 'Invalid dataObject.' },
    });
  }

  downloadZip() {
    return checkSchema({ ids: IDS_SCHEMA });
  }

  getFileIdsWithP7s() {
    return checkSchema({ ids: IDS_SCHEMA });
  }

  createAsice() {
    return checkSchema({
      manifestFileId: uuidField('body', 'Invalid manifestFileId.'),
      filesIds: { in: ['body'], custom: { options: isIdList } },
    });
  }

  createAsics() {
    return checkSchema({ fileId: uuidField('body', 'Invalid fileId.') });
  }
}
