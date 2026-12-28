import type { ErrorObject } from 'ajv';

import type { ValidationError } from './normalizeErrors';

const toMessage = ({ keyword, message = '', params }: ErrorObject): string => {
  if (keyword === 'minLength') return `should NOT be shorter than ${params.limit} characters`;
  if (keyword === 'maxLength') return `should NOT be longer than ${params.limit} characters`;
  return message.replace(/^must\b/, 'should');
};

// The translations and `normalizeErrors` expect ajv 6 wording and data paths. The register schemas are flat.
export default (errors: ErrorObject[] | null | undefined): ValidationError[] =>
  (errors || []).map((error) => ({
    dataPath: error.instancePath.replace(/\//g, '.'),
    params: error.params,
    message: toMessage(error),
  }));
