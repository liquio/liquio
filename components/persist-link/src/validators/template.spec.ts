import { matchedData, validationResult } from 'express-validator';

import { TemplateValidator, isValidJsonMap } from './template';

describe('isValidJsonMap', () => {
  it.each([undefined, null, {}, { a: 'path', b: 'async () => 1' }])('accepts %p', (v) => {
    expect(isValidJsonMap(v)).toBe(true);
  });

  it.each([{ a: 1 }, { a: null }, { a: { b: 'c' } }, ['x'], 'str', 5, { a: 'x'.repeat(10001) }])('rejects %p', (v) => {
    expect(isValidJsonMap(v)).toBe(false);
  });
});

describe('TemplateValidator', () => {
  const validator = new TemplateValidator({});

  const run = async (method: 'create' | 'update' | 'findById' | 'delete', input: { params?: object; body?: object }) => {
    const req = { params: {}, query: {}, body: {}, headers: {}, ...input };
    await validator[method]().run(req);
    return {
      invalid: validationResult(req)
        .array()
        .map((error) => (error.type === 'field' ? error.path : error.type)),
      data: matchedData(req),
    };
  };

  it.each(['findById', 'delete'] as const)('%s converts a valid id and rejects others', async (method) => {
    expect(await run(method, { params: { id: '7' } })).toEqual({ invalid: [], data: { id: 7 } });
    for (const id of ['0', '2147483648', 'x']) {
      expect((await run(method, { params: { id } })).invalid).toEqual(['id']);
    }
  });

  it('requires a name and a method on create', async () => {
    expect((await run('create', {})).invalid).toEqual(['name', 'method']);
  });

  it('allows a partial update and keeps null values', async () => {
    const result = await run('update', { params: { id: '1' }, body: { html: null, jsonMap: null, options: null } });

    expect(result).toEqual({ invalid: [], data: { id: 1, html: null, jsonMap: null, options: null } });
  });

  it('rejects invalid body fields', async () => {
    const body = { name: null, method: 'a'.repeat(256), html: 1, pdf: 'a\u0000', jsonMap: { a: 1 }, options: [] };

    expect((await run('update', { params: { id: '1' }, body })).invalid).toEqual(['name', 'method', 'html', 'pdf', 'jsonMap', 'options']);
  });
});
