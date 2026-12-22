import { Schema, checkSchema } from 'express-validator';

import { isIntBetween, isNullable, isPlainObject, isShortText, isText } from './rules';
import { Validator } from './validator';

const MAX_ID = 2147483647;
const MAX_JSON_MAP_ENTRIES = 100;
const MAX_JSON_MAP_VALUE_LENGTH = 10000;

/**
 * Is valid template jsonMap: plain object of strings (paths or arrow function sources) with bounded size.
 */
export function isValidJsonMap(jsonMap: unknown): boolean {
  if (jsonMap === undefined || jsonMap === null) {
    return true;
  }
  if (!isPlainObject(jsonMap)) {
    return false;
  }
  const entries = Object.entries(jsonMap);
  return (
    entries.length <= MAX_JSON_MAP_ENTRIES && entries.every(([, value]) => typeof value === 'string' && value.length <= MAX_JSON_MAP_VALUE_LENGTH)
  );
}

const ID_SCHEMA: Schema = {
  id: { in: ['params'], custom: { options: isIntBetween(1, MAX_ID) }, toInt: true, errorMessage: 'Invalid id.' },
};

const bodySchema = (isPartial: boolean): Schema => ({
  name: { in: ['body'], optional: isPartial, custom: { options: isShortText }, errorMessage: 'Invalid name.' },
  method: { in: ['body'], optional: isPartial, custom: { options: isShortText }, errorMessage: 'Invalid method.' },
  html: { in: ['body'], optional: true, custom: { options: isNullable(isText) }, errorMessage: 'Invalid html.' },
  pdf: { in: ['body'], optional: true, custom: { options: isNullable(isText) }, errorMessage: 'Invalid pdf.' },
  jsonMap: { in: ['body'], optional: true, custom: { options: isValidJsonMap }, errorMessage: 'Invalid jsonMap.' },
  options: { in: ['body'], optional: true, custom: { options: isNullable(isPlainObject) }, errorMessage: 'Invalid options.' },
});

export class TemplateValidator extends Validator {
  static singleton: TemplateValidator;

  constructor(validationConfig: object) {
    super(validationConfig);

    if (!TemplateValidator.singleton) {
      TemplateValidator.singleton = this;
    }
    return TemplateValidator.singleton;
  }

  findById() {
    return checkSchema(ID_SCHEMA);
  }

  create() {
    return checkSchema(bodySchema(false));
  }

  update() {
    return checkSchema({ ...ID_SCHEMA, ...bodySchema(true) });
  }

  delete() {
    return checkSchema(ID_SCHEMA);
  }
}
