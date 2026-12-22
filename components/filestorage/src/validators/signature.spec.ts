import { checkSchema, matchedData, validationResult } from 'express-validator';

import { SignatureValidator } from './signature';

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

describe('SignatureValidator', () => {
  const validator = new SignatureValidator({});
  const body = { fileId: UUID, signedData: 'a', signature: 'b', certificate: 'c' };

  it('converts list parameters and treats an empty file_id as absent', async () => {
    const result = await run(validator.getAll(), { query: { limit: '1000', file_id: '' } });

    expect(result).toEqual({ invalid: [], data: { limit: 1000 } });
  });

  it('rejects an invalid file_id', async () => {
    expect((await run(validator.getAll(), { query: { file_id: 'x' } })).invalid).toEqual(['file_id: Invalid file_id.']);
  });

  it('accepts a full body on create', async () => {
    expect(await run(validator.create(), { body })).toEqual({ invalid: [], data: body });
  });

  it.each(['fileId', 'signedData', 'signature', 'certificate'])('create requires %s', async (field) => {
    const result = await run(validator.create(), { body: { ...body, [field]: undefined } });

    expect(result.invalid).toEqual([`${field}: Invalid ${field}.`]);
  });

  it('accepts a partial body on update and checks what is sent', async () => {
    const params = { id: UUID };

    expect((await run(validator.update(), { params })).invalid).toEqual([]);
    expect((await run(validator.update(), { params, body: { signature: '\u0000', meta: [] } })).invalid).toEqual([
      'signature: Invalid signature.',
      'meta: Invalid meta.',
    ]);
  });

  it.each(['findById', 'delete'] as const)('%s requires a UUID', async (method) => {
    expect((await run(validator[method](), { params: { id: 'x' } })).invalid).toEqual(['id: Invalid id.']);
  });

  it('requires a UUID file ID to delete by file', async () => {
    expect((await run(validator.deleteByFileId(), { params: { fileId: 'x' } })).invalid).toEqual(['fileId: Invalid fileId.']);
  });
});
