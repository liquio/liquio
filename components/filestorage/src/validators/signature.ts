import { checkSchema, Schema } from 'express-validator';

import { isPlainObject, isText } from './rules';
import { PAGINATION_SCHEMA, uuidField, Validator } from './validator';

const BODY_SCHEMA: Schema = {
  fileId: uuidField('body', 'Invalid fileId.'),
  signedData: { in: ['body'], custom: { options: isText }, errorMessage: 'Invalid signedData.' },
  signature: { in: ['body'], custom: { options: isText }, errorMessage: 'Invalid signature.' },
  certificate: { in: ['body'], custom: { options: isText }, errorMessage: 'Invalid certificate.' },
  meta: { in: ['body'], optional: true, custom: { options: isPlainObject }, errorMessage: 'Invalid meta.' },
};

export class SignatureValidator extends Validator {
  static singleton: SignatureValidator;

  constructor(validationConfig: object) {
    super(validationConfig);

    if (!SignatureValidator.singleton) {
      SignatureValidator.singleton = this;
    }
    return SignatureValidator.singleton;
  }

  getAll() {
    return checkSchema({
      ...PAGINATION_SCHEMA,
      file_id: { ...uuidField('query', 'Invalid file_id.'), optional: { options: { values: 'falsy' } } },
    });
  }

  findById() {
    return checkSchema({ id: uuidField('params', 'Invalid id.') });
  }

  create() {
    return checkSchema(BODY_SCHEMA);
  }

  update() {
    const body = Object.fromEntries(Object.entries(BODY_SCHEMA).map(([field, schema]) => [field, { ...schema, optional: true }]));
    return checkSchema({ id: uuidField('params', 'Invalid id.'), ...body });
  }

  delete() {
    return checkSchema({ id: uuidField('params', 'Invalid id.') });
  }

  deleteByFileId() {
    return checkSchema({ fileId: uuidField('params', 'Invalid fileId.') });
  }
}
