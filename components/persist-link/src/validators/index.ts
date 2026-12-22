import { RequestHandler } from 'express';
import { checkSchema, validationResult } from 'express-validator';

import Controller from '../controllers/controller';
import { LinkValidator } from './link';
import { TemplateValidator } from './template';
import { Validator } from './validator';

type SchemaChains = ReturnType<typeof checkSchema>;

export class Validators {
  static singleton: Validators;

  private validators: Record<string, Validator>;
  private controller: Controller;

  constructor(config: object) {
    if (!Validators.singleton) {
      this.controller = new Controller(config);
      this.validators = {
        link: new LinkValidator(config),
        template: new TemplateValidator(config),
      };
      Validators.singleton = this;
    }
    return Validators.singleton;
  }

  getHandler(validatorName: string, methodName: string): SchemaChains | undefined {
    const validator = this.validators[validatorName];
    // The method name comes from the router, so it is looked up dynamically.
    const schema = validator && (validator as unknown as Record<string, (() => SchemaChains) | undefined>)[methodName];
    return schema?.call(validator);
  }

  getValidationResultHandler(): RequestHandler {
    return (req, res, next) => {
      const result = validationResult(req);
      if (result.isEmpty()) return next();

      // Only the path and the message are copied: the received value must not reach the response or the log.
      const details = result
        .array({ onlyFirstError: true })
        .map((error) => ({ path: error.type === 'field' ? error.path : '', message: String(error.msg) }));
      this.controller.responseError(res, details[0].message, 400, details);
    };
  }
}
