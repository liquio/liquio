import { checkSchema, matchedData, validationResult } from 'express-validator';

import { FileValidator } from './file';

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

const encode = (value: string) => Buffer.from(value).toString('base64');

describe('FileValidator', () => {
  const validator = new FileValidator({});

  it('converts list parameters and drops empty filters', async () => {
    const result = await run(validator.getAll(), { query: { offset: '0', limit: '5', name: '', container_id: '' } });

    expect(result).toEqual({ invalid: [], data: { offset: 0, limit: 5 } });
  });

  it('rejects invalid list filters', async () => {
    const result = await run(validator.getAll(), { query: { name: ['a'], container_id: 'x' } });

    expect(result.invalid).toEqual(['name: Invalid name.', 'container_id: Invalid container_id.']);
  });

  it.each(['findInfoById', 'download', 'downloadPreview', 'delete', 'copy'] as const)('%s requires a UUID', async (method) => {
    expect((await run(validator[method](), { params: { id: UUID } })).invalid).toEqual([]);
    expect((await run(validator[method](), { params: { id: 'abc' } })).invalid).toEqual(['id: Invalid file ID.']);
  });

  it('checks the P7S query', async () => {
    const params = { id: UUID };

    const valid = await run(validator.getP7sSignatureByFileId(), { params, query: { as_file: 'false', not_last_user_id: '' } });
    const invalid = await run(validator.getP7sSignatureByFileId(), {
      params,
      query: { as_file: '1', as_base64: 'yes', not_last_user_id: ['a'] },
    });

    expect(valid).toEqual({ invalid: [], data: { id: UUID, as_file: 'false' } });
    expect(invalid.invalid).toEqual(['as_file: Invalid as_file.', 'as_base64: Invalid as_base64.', 'not_last_user_id: Invalid not_last_user_id.']);
  });

  it('keeps a null description on update', async () => {
    const result = await run(validator.update(), { params: { id: UUID }, body: { description: null } });

    expect(result).toEqual({ invalid: [], data: { id: UUID, description: null } });
  });

  it.each([
    ['name', 1, 'Name should be a string.'],
    ['name', null, 'Name should be a string.'],
    ['description', 'a'.repeat(256), 'Invalid description.'],
    ['containerId', 0, 'Invalid containerId.'],
    ['meta', 'x', 'Invalid meta.'],
  ])('update rejects %s=%p', async (field, value, message) => {
    const result = await run(validator.update(), { params: { id: UUID }, body: { [field]: value } });

    expect(result.invalid).toEqual([`${field}: ${message}`]);
  });

  it('accepts an upload with any string name and an encoded meta object', async () => {
    const query = { name: 'a'.repeat(300), container_id: '1', meta: encode('{"a":1}'), with_preview: 'false' };

    expect(await run(validator.upload(), { query })).toEqual({ invalid: [], data: query });
  });

  it('requires a name and a container on upload', async () => {
    expect((await run(validator.upload(), {})).invalid).toEqual(['name: Invalid name.', 'container_id: Invalid container_id.']);
  });

  it.each(['not-json', encode('[1]'), encode('null'), ['a']])('uploadArchive rejects meta=%p', async (meta) => {
    const result = await run(validator.uploadArchive(), { query: { meta } });

    expect(result.invalid).toEqual(['meta: Can not parse meta as BASE64 of JSON string.']);
  });

  it('accepts an empty file list and a null dataObject for a manifest', async () => {
    const body = { filesIds: [], dataObject: null };

    expect(await run(validator.createAsicManifest(), { body })).toEqual({ invalid: [], data: body });
  });

  it.each([
    [undefined, 'Files IDs should be an array.'],
    [UUID, 'Files IDs should be an array.'],
    [[UUID, 'x'], 'Invalid file ID.'],
    [[[UUID]], 'Invalid file ID.'],
    [[UUID, [UUID]], 'Invalid file ID.'],
    [[{ toString: 'x' }], 'Invalid file ID.'],
    [[null], 'Invalid file ID.'],
  ])('createAsicManifest rejects filesIds=%p', async (filesIds, message) => {
    expect((await run(validator.createAsicManifest(), { body: { filesIds } })).invalid).toEqual([`filesIds: ${message}`]);
  });

  it.each([UUID, UUID.toUpperCase(), '00000000-0000-0000-0000-000000000000'])('accepts the ID %s', async (id) => {
    expect((await run(validator.findInfoById(), { params: { id } })).invalid).toEqual([]);
    expect((await run(validator.createAsicManifest(), { body: { filesIds: [id, id] } })).invalid).toEqual([]);
    expect((await run(validator.createAsics(), { body: { fileId: id } })).invalid).toEqual([]);
  });

  it.each([[[UUID]], [[UUID, UUID]], [[]], [`${UUID}x`], [undefined]])('rejects a single ID given as %p', async (id) => {
    expect((await run(validator.findInfoById(), { params: { id } })).invalid).toEqual(['id: Invalid file ID.']);
    expect((await run(validator.createAsics(), { body: { fileId: id } })).invalid).toEqual(['fileId: Invalid fileId.']);
  });

  it.each(['downloadZip', 'getFileIdsWithP7s'] as const)('%s checks the ID list', async (method) => {
    expect((await run(validator[method](), { params: { ids: `${UUID},,${UUID}` } })).invalid).toEqual([]);
    expect((await run(validator[method](), { params: { ids: 'a,b' } })).invalid).toEqual(['ids: Invalid file ID.']);
  });

  it('checks the ASiC-E body', async () => {
    expect((await run(validator.createAsice(), { body: { manifestFileId: UUID, filesIds: UUID } })).invalid).toEqual([]);
    expect((await run(validator.createAsice(), { body: {} })).invalid).toEqual([
      'manifestFileId: Invalid manifestFileId.',
      'filesIds: Files IDs should be an array.',
    ]);
  });

  it('checks the ASiC-S body', async () => {
    expect((await run(validator.createAsics(), { body: { fileId: UUID } })).invalid).toEqual([]);
    expect((await run(validator.createAsics(), { body: { fileId: 1 } })).invalid).toEqual(['fileId: Invalid fileId.']);
  });
});
