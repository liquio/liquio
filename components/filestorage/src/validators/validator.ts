import { Location, ParamSchema, Schema } from 'express-validator';

import { isIntBetween } from './rules';

export const MAX_ID = 2147483647;

export const PAGINATION_SCHEMA: Schema = {
  offset: { in: ['query'], optional: true, custom: { options: isIntBetween(0, MAX_ID) }, toInt: true, errorMessage: 'Invalid offset.' },
  limit: {
    in: ['query'],
    optional: true,
    custom: { options: isIntBetween(0, Number.MAX_SAFE_INTEGER) },
    toInt: true,
    errorMessage: 'Invalid limit.',
  },
};

export const uuidField = (location: Location, errorMessage: string): ParamSchema => ({
  in: [location],
  isString: { bail: true },
  isUUID: { options: 'loose' },
  errorMessage,
});

export class Validator {
  public validationConfig: object;

  constructor(validationConfig: object) {
    this.validationConfig = validationConfig;
  }
}
