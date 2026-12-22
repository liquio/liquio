import { checkSchema, matchedData, validationResult } from 'express-validator';

import { ContainerValidator } from './container';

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

describe('ContainerValidator', () => {
  const validator = new ContainerValidator({});

  it('converts list parameters to integers', async () => {
    const result = await run(validator.getAll(), { query: { offset: '2', limit: '1000', parent_id: '3' } });

    expect(result).toEqual({ invalid: [], data: { offset: 2, limit: 1000, parent_id: 3 } });
  });

  it('treats an empty parent_id as absent', async () => {
    expect(await run(validator.getAll(), { query: { parent_id: '' } })).toEqual({ invalid: [], data: {} });
  });

  it.each([
    ['offset', 'abc'],
    ['offset', ['1', '2']],
    ['limit', '-1'],
    ['limit', '10abc'],
    ['parent_id', '0'],
  ])('rejects list parameter %s=%p', async (field, value) => {
    expect((await run(validator.getAll(), { query: { [field]: value } })).invalid).toEqual([`${field}: Invalid ${field}.`]);
  });

  it.each(['findById', 'delete'] as const)('%s converts and checks the ID', async (method) => {
    expect((await run(validator[method](), { params: { id: '5' } })).data).toEqual({ id: 5 });
    expect((await run(validator[method](), { params: { id: '2147483648' } })).invalid).toEqual(['id: Invalid id.']);
  });

  it('keeps null for nullable body fields', async () => {
    const body = { name: 'a', description: null, parentId: null, meta: {} };

    expect(await run(validator.create(), { body })).toEqual({ invalid: [], data: body });
  });

  it.each([
    ['name', undefined],
    ['name', 'a'.repeat(256)],
    ['description', 1],
    ['parentId', 'x'],
    ['meta', null],
    ['meta', []],
  ])('create rejects %s=%p', async (field, value) => {
    const result = await run(validator.create(), { body: { name: 'a', [field]: value } });

    expect(result.invalid).toEqual([`${field}: Invalid ${field}.`]);
  });

  it('does not require a name on update', async () => {
    expect((await run(validator.update(), { params: { id: '1' } })).invalid).toEqual([]);
    expect((await run(validator.update(), { params: { id: 'x' }, body: { name: 1 } })).invalid).toEqual(['id: Invalid id.', 'name: Invalid name.']);
  });
});
