import { checkSchema, matchedData, validationResult } from 'express-validator';

import { TestValidator } from './test';

const run = async (chains: ReturnType<typeof checkSchema>, input: { params?: object; query?: object; body?: object }) => {
  const req = { params: {}, query: {}, body: {}, headers: {}, ...input };
  // One by one, as Express runs them: the error order follows the schema.
  for (const chain of chains) {
    await chain.run(req);
  }
  return {
    invalid: validationResult(req)
      .array({ onlyFirstError: true })
      .map((error) => (error.type === 'field' ? `${error.path}: ${error.msg}` : error.type)),
    data: matchedData(req),
  };
};

describe('TestValidator', () => {
  const validator = new TestValidator({});

  it.each([
    ['pingWithAuth', 'health_check'],
    ['checkOpenstackProvider', 'count_object'],
  ] as const)('%s accepts only boolean flags', async (method, field) => {
    expect((await run(validator[method](), {})).invalid).toEqual([]);
    expect((await run(validator[method](), { query: { [field]: 'false' } })).invalid).toEqual([]);
    expect((await run(validator[method](), { query: { [field]: '1' } })).invalid).toEqual([`${field}: Invalid ${field}.`]);
  });
});
