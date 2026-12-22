import { matchedData, validationResult } from 'express-validator';

import { LinkValidator } from './link';

const UUID = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';
const HASH = 'a'.repeat(32);

describe('LinkValidator', () => {
  const validator = new LinkValidator({});
  const simple = { type: 'simple', options: { url: 'https://example.com', redirect: true } };

  const create = async (body: unknown) => {
    const req = { params: {}, query: {}, body, headers: {} };
    await validator.create().run(req);
    return {
      invalid: validationResult(req)
        .array()
        .map((error) => (error.type === 'field' ? error.path : error.type)),
      data: matchedData(req, { locations: ['body'] }),
    };
  };

  it.each([HASH, `${'0123456789abcdef-'.repeat(8)}01234567`, `${HASH}.pdf`, 'a'.repeat(255)])('accepts definedHash %p', async (definedHash) => {
    expect((await create({ ...simple, definedHash })).invalid).toEqual([]);
  });

  it.each(['a'.repeat(31), 'a'.repeat(256), 12345, `${HASH}/x`, `${HASH}?x`, `${HASH} x`, [HASH]])('rejects definedHash %p', async (definedHash) => {
    expect((await create({ ...simple, definedHash })).invalid).toEqual(['definedHash']);
  });

  it.each(['', null])('treats definedHash %p as absent', async (definedHash) => {
    const result = await create({ ...simple, definedHash });

    expect(result).toEqual({ invalid: [], data: simple });
  });

  it.each(['constructor', '__proto__'])('rejects type %p', async (type) => {
    expect((await create({ type, options: {} })).invalid).toEqual(['type']);
  });

  it('rejects an array type that would skip the fileId check', async () => {
    expect((await create({ type: ['filestorage'], options: { fileId: '../x' } })).invalid).toEqual(['type']);
  });

  it.each([[[]], [null], ['x'], [undefined]])('rejects options %p', async (options) => {
    expect((await create({ type: 'simple', options })).invalid).toEqual(['options']);
  });

  it('rejects a request without a body', async () => {
    expect((await create(undefined)).invalid).toEqual(['type', 'options']);
  });

  it('keeps extra option keys and adds none', async () => {
    const { data } = await create(simple);

    expect(data.options).toStrictEqual(simple.options);
  });

  it.each([
    ['filestorage', { fileId: UUID }, []],
    ['filestorage', { fileId: UUID.toUpperCase() }, []],
    ['filestorage', { fileId: '00000000-0000-0000-0000-000000000000' }, []],
    ['filestorage', { fileId: '../x' }, ['options']],
    ['filestorage', { fileId: [UUID] }, ['options']],
    ['filestorage', { fileId: [UUID, UUID] }, ['options']],
    ['filestorage', { fileId: [] }, ['options']],
    ['filestorage', {}, ['options']],
    ['external', { filter: {} }, []],
    ['external', { filter: 'x' }, ['options']],
    ['openStack', { fileName: 'report.pdf' }, []],
    ['openStack', { fileName: '../other/file' }, ['options']],
  ])('checks %s options %p', async (type, options, invalid) => {
    expect((await create({ type, options })).invalid).toEqual(invalid);
  });

  it('reports a bad fileId on options with the provider message', async () => {
    const req = { params: {}, query: {}, body: { type: 'filestorage', options: { fileId: 'x' } }, headers: {} };

    await validator.create().run(req);

    expect(validationResult(req).array()).toMatchObject([{ path: 'options', msg: 'Invalid provider options.' }]);
  });

  it('rejects a non-boolean small', async () => {
    expect((await create({ ...simple, small: 'true' })).invalid).toEqual(['small']);
  });

  const open = async (query: object, hash = 'old link') => {
    const req = { params: { hash }, query, body: {}, headers: {} };
    await validator.open().run(req);
    return { valid: validationResult(req).isEmpty(), data: matchedData(req, { locations: ['query'] }) };
  };

  it('passes flags through unchecked', async () => {
    const query = { response_type: 'abc', convert: '1', show_in_browser: ['true', 'true'] };

    expect(await open(query)).toEqual({ valid: true, data: query });
  });

  it.each(['../x', 'a/b', 'a.b', ['pdf'], 'a'.repeat(17)])('rejects source_format %p', async (source_format) => {
    expect((await open({ source_format })).valid).toBe(false);
  });

  it('treats an empty format as absent', async () => {
    expect(await open({ source_format: '', target_format: '' })).toEqual({ valid: true, data: {} });
  });

  it.each(['', 'a'.repeat(256), 'a\nb', 'a\u007f'])('rejects hash %p', async (hash) => {
    expect((await open({}, hash)).valid).toBe(false);
  });
});
