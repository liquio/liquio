import { RequestHandler } from 'express';
import { checkSchema, validationResult } from 'express-validator';

import { Controller } from '../controllers/controller';
import { ContainerValidator } from './container';
import { FileValidator } from './file';
import { P7sSignatureValidator } from './p7s_signature';
import { SignatureValidator } from './signature';
import { TestValidator } from './test';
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
        test: new TestValidator(config),
        containers: new ContainerValidator(config),
        files: new FileValidator(config),
        signatures: new SignatureValidator(config),
        p7sSignatures: new P7sSignatureValidator(config),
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

  getValidationResultHandler(message?: string): RequestHandler {
    return (req, res, next) => {
      const result = validationResult(req);
      if (result.isEmpty()) return next();

      // Only the path and the message are copied: the received value must not reach the response or the log.
      const details = result
        .array({ onlyFirstError: true })
        .map((error) => ({ path: error.type === 'field' ? error.path : '', message: String(error.msg) }));
      this.controller.responseError(res, message ?? details[0].message, 400, details);
    };
  }
}
