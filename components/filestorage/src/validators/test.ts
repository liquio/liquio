import { checkSchema } from 'express-validator';

import { isFlag } from './rules';
import { Validator } from './validator';

export class TestValidator extends Validator {
  static singleton: TestValidator;

  constructor(validationConfig: object) {
    super(validationConfig);

    if (!TestValidator.singleton) {
      TestValidator.singleton = this;
    }
    return TestValidator.singleton;
  }

  pingWithAuth() {
    return checkSchema({
      health_check: { in: ['query'], optional: true, custom: { options: isFlag }, errorMessage: 'Invalid health_check.' },
    });
  }

  checkOpenstackProvider() {
    return checkSchema({
      count_object: { in: ['query'], optional: true, custom: { options: isFlag }, errorMessage: 'Invalid count_object.' },
    });
  }
}
