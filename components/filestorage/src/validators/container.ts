import { checkSchema, ParamSchema, Schema } from 'express-validator';

import { isIntBetween, isNullable, isPlainObject, isShortText } from './rules';
import { MAX_ID, PAGINATION_SCHEMA, Validator } from './validator';

const ID_SCHEMA: ParamSchema = { in: ['params'], custom: { options: isIntBetween(1, MAX_ID) }, toInt: true, errorMessage: 'Invalid id.' };

const BODY_SCHEMA: Schema = {
  name: { in: ['body'], custom: { options: isShortText }, errorMessage: 'Invalid name.' },
  description: { in: ['body'], optional: true, custom: { options: isNullable(isShortText) }, errorMessage: 'Invalid description.' },
  parentId: { in: ['body'], optional: true, custom: { options: isNullable(isIntBetween(1, MAX_ID)) }, errorMessage: 'Invalid parentId.' },
  meta: { in: ['body'], optional: true, custom: { options: isPlainObject }, errorMessage: 'Invalid meta.' },
};

export class ContainerValidator extends Validator {
  static singleton: ContainerValidator;

  constructor(validationConfig: object) {
    super(validationConfig);

    if (!ContainerValidator.singleton) {
      ContainerValidator.singleton = this;
    }
    return ContainerValidator.singleton;
  }

  getAll() {
    return checkSchema({
      ...PAGINATION_SCHEMA,
      parent_id: {
        in: ['query'],
        optional: { options: { values: 'falsy' } },
        custom: { options: isIntBetween(1, MAX_ID) },
        toInt: true,
        errorMessage: 'Invalid parent_id.',
      },
    });
  }

  findById() {
    return checkSchema({ id: ID_SCHEMA });
  }

  create() {
    return checkSchema(BODY_SCHEMA);
  }

  update() {
    return checkSchema({ id: ID_SCHEMA, ...BODY_SCHEMA, name: { ...BODY_SCHEMA.name, optional: true } });
  }

  delete() {
    return checkSchema({ id: ID_SCHEMA });
  }
}
