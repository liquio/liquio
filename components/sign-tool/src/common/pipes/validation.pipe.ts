import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { ValidationError } from 'class-validator';

export const MAX_REPORTED_ERRORS = 10;
export const MAX_PROPERTY_NAME_LENGTH = 64;
export const MAX_VALIDATION_MESSAGE_LENGTH = 1024;

const ELLIPSIS = '...';

function shortenPropertyName(message: string, property: string): string {
  if (property.length <= MAX_PROPERTY_NAME_LENGTH) {
    return message;
  }
  const shortName = property.slice(0, MAX_PROPERTY_NAME_LENGTH) + ELLIPSIS;
  // A replacer function keeps `$` patterns in client-chosen names literal
  return message.replace(property, () => shortName);
}

/** Collects constraint messages depth-first, up to one more than is reported. */
function collectMessages(errors: ValidationError[], messages: string[]): void {
  for (const error of errors) {
    for (const message of Object.values(error.constraints ?? {})) {
      if (messages.length > MAX_REPORTED_ERRORS) {
        return;
      }
      messages.push(shortenPropertyName(message, error.property));
    }
    collectMessages(error.children ?? [], messages);
  }
}

export function formatValidationErrors(errors: ValidationError[]): string {
  const messages: string[] = [];
  collectMessages(errors, messages);

  if (messages.length > MAX_REPORTED_ERRORS) {
    messages.splice(MAX_REPORTED_ERRORS, messages.length, ELLIPSIS);
  }

  const result = messages.join('; ');
  if (result.length <= MAX_VALIDATION_MESSAGE_LENGTH) {
    return result;
  }
  return result.slice(0, MAX_VALIDATION_MESSAGE_LENGTH - ELLIPSIS.length) + ELLIPSIS;
}

export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    forbidUnknownValues: true,
    stopAtFirstError: true,
    transform: false,
    validationError: { target: false, value: false },
    exceptionFactory: (errors: ValidationError[]) => new BadRequestException(formatValidationErrors(errors)),
  });
}
