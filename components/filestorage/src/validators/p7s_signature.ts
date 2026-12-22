import { checkSchema, Schema } from 'express-validator';

import { isPlainObject, isText } from './rules';
import { uuidField, Validator } from './validator';

const BODY_SCHEMA: Schema = {
  p7s: { in: ['body'], custom: { options: isText }, errorMessage: 'Invalid p7s.' },
  meta: { in: ['body'], optional: true, custom: { options: isPlainObject }, errorMessage: 'Invalid meta.' },
};

export class P7sSignatureValidator extends Validator {
  static singleton: P7sSignatureValidator;

  constructor(validationConfig: object) {
    super(validationConfig);

    if (!P7sSignatureValidator.singleton) {
      P7sSignatureValidator.singleton = this;
    }
    return P7sSignatureValidator.singleton;
  }

  findInfoByFileId() {
    return checkSchema({ fileId: uuidField('params', 'Invalid fileId.') });
  }

  findById() {
    return checkSchema({ id: uuidField('params', 'Invalid id.') });
  }

  create() {
    return checkSchema({ fileId: uuidField('body', 'Invalid fileId.'), ...BODY_SCHEMA });
  }

  update() {
    return checkSchema({ id: uuidField('params', 'Invalid id.'), ...BODY_SCHEMA, p7s: { ...BODY_SCHEMA.p7s, optional: true } });
  }

  delete() {
    return checkSchema({ id: uuidField('params', 'Invalid id.') });
  }

  deleteByFileId() {
    return checkSchema({ fileId: uuidField('params', 'Invalid fileId.') });
  }
}
