import { checkSchema, matchedData, validationResult } from 'express-validator';

import { P7sSignatureValidator } from './p7s_signature';

const UUID = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';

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

describe('P7sSignatureValidator', () => {
  const validator = new P7sSignatureValidator({});

  it('accepts a full body on create', async () => {
    const body = { fileId: UUID, p7s: 'abc', meta: {} };

    expect(await run(validator.create(), { body })).toEqual({ invalid: [], data: body });
  });

  it('requires fileId and p7s on create', async () => {
    expect((await run(validator.create(), {})).invalid).toEqual(['fileId: Invalid fileId.', 'p7s: Invalid p7s.']);
  });

  it('does not require a body on update', async () => {
    expect((await run(validator.update(), { params: { id: UUID } })).invalid).toEqual([]);
  });

  it.each(['findById', 'delete'] as const)('%s requires a UUID', async (method) => {
    expect((await run(validator[method](), { params: { id: 'x' } })).invalid).toEqual(['id: Invalid id.']);
  });

  it.each(['findInfoByFileId', 'deleteByFileId'] as const)('%s requires a UUID file ID', async (method) => {
    expect((await run(validator[method](), { params: { fileId: UUID } })).invalid).toEqual([]);
    expect((await run(validator[method](), { params: { fileId: 'x' } })).invalid).toEqual(['fileId: Invalid fileId.']);
  });
});
