import { beforeAll, describe, expect, it, vi } from 'vitest';

import validateData from './validateData';

type Data = Record<string, unknown>;
interface Row {
  keyword: string;
  path: string;
  dataPath: string;
  message: string;
  params?: Data;
}
type Validate = (data: Data, schema: Data) => Promise<Row[]>;

// The worker registers its listener on `self` when imported; catch it and drive it directly.
let onMessage: (event: { data: Data }) => Promise<void>;
let posted: { result: Row[] };

beforeAll(async () => {
  const add = vi.spyOn(self, 'addEventListener').mockImplementation(((type: string, listener: typeof onMessage) => {
    if (type === 'message') onMessage = listener;
  }) as never);
  await import('./worker');
  add.mockRestore();
});

const runSync: Validate = async (data, schema) => validateData(structuredClone(data), schema as never) as never;

const runWorker: Validate = async (data, schema) => {
  const post = vi.spyOn(self, 'postMessage').mockImplementation(((message: typeof posted) => {
    posted = message;
  }) as never);
  await onMessage({ data: { commandId: '1', pageDataOrigin: structuredClone(data), schema, documentData: {} } });
  post.mockRestore();
  return posted.result;
};

const brief = (errors: Row[]) => errors.map(({ keyword, path, message }) => ({ keyword, path, message }));

describe.each([
  ['validateData', runSync],
  ['worker', runWorker],
])('%s ajv errors', (_name, run) => {
  it('returns nothing for valid data', async () => {
    expect(await run({ a: 'x' }, { type: 'object', properties: { a: { type: 'string' } }, required: ['a'] })).toEqual([]);
  });

  it('reports required, type and length errors with their wording and params', async () => {
    const errors = await run(
      { n: 'x', short: 'a', long: 'abc', low: 1 },
      {
        type: 'object',
        properties: { n: { type: 'number' }, short: { minLength: 2 }, long: { maxLength: 2 }, low: { minimum: 5 } },
        required: ['missing'],
      },
    );
    expect(brief(errors)).toEqual(
      expect.arrayContaining([
        { keyword: 'required', path: 'missing', message: "should have required property 'missing'" },
        { keyword: 'type', path: 'n', message: 'should be number' },
        { keyword: 'minLength', path: 'short', message: 'should NOT be shorter than 2 characters' },
        { keyword: 'maxLength', path: 'long', message: 'should NOT be longer than 2 characters' },
        { keyword: 'minimum', path: 'low', message: 'should be >= 5' },
      ]),
    );
    expect(errors).toHaveLength(5);
    expect(errors.find((e) => e.keyword === 'minimum')?.params).toMatchObject({ comparison: '>=', limit: 5 });
  });

  it('builds legacy data paths for nested objects, arrays and unusual keys', async () => {
    const errors = await run(
      { step: { list: [{ name: 1 }], 'first name': 2, 'with-dash': 3 } },
      {
        type: 'object',
        properties: {
          step: {
            type: 'object',
            properties: {
              list: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' } } } },
              'first name': { type: 'string' },
              'with-dash': { type: 'string' },
            },
          },
        },
      },
    );
    expect(errors.map((e) => [e.dataPath, e.path])).toEqual([
      ['.step.list[0].name', 'step.list.0.name'],
      [".step['first name']", "step['first name']"],
      [".step['with-dash']", "step['with-dash']"],
    ]);
  });

  it('reports a nested missing property under its parent', async () => {
    const errors = await run({ step: {} }, { type: 'object', properties: { step: { type: 'object', required: ['city'] } } });
    expect(errors.map((e) => [e.dataPath, e.path])).toEqual([['.step', 'step.city']]);
  });

  it('drops null fields before validating', async () => {
    const errors = await run({ a: null }, { type: 'object', properties: { a: { type: 'string' } }, required: ['a'] });
    expect(errors.map((e) => e.keyword)).toEqual(['required']);
  });

  it('supports the custom keywords', async () => {
    const errors = await run(
      { phone: {}, group: { propertiesHasOptions: { x: true }, x: [] } },
      {
        type: 'object',
        properties: {
          phone: { type: 'object', contactConfirmation: true },
          group: { type: 'object', allVisibleRequired: true },
        },
      },
    );
    expect(errors.map((e) => [e.keyword, e.path])).toEqual([
      ['contactConfirmation', 'phone'],
      ['allVisibleRequired', 'group'],
    ]);
  });

  it.each([
    ['email', 'a@b.co', 'nope'],
    ['date', '2024-02-29', '2023-02-30x'],
    ['date-time', '2024-01-01T10:00:00Z', 'yesterday'],
    ['uri', 'https://example.com/a', 'not a uri'],
  ])('validates the %s format', async (format, good, bad) => {
    const schema = { type: 'object', properties: { v: { type: 'string', format } } };
    expect(await run({ v: good }, schema)).toEqual([]);
    expect(brief(await run({ v: bad }, schema))).toEqual([{ keyword: 'format', path: 'v', message: `should match format "${format}"` }]);
  });

  it.each([
    ['form-only keywords', { control: 'text.area', hidden: 'false', description: 'd', mask: '##', sample: 1 }],
    ['a draft-04 `id`', { id: 'legacy' }],
    ['`nullable` without a type', { type: undefined, nullable: true }],
  ])('tolerates %s', async (_title, extra) => {
    expect(await run({ v: 'x' }, { type: 'object', properties: { v: { type: 'string', ...extra } } })).toEqual([]);
  });

  it('accepts a schema with a root `id` and keeps a property named `id`', async () => {
    const schema = { id: 'root', type: 'object', properties: { id: { type: 'number' } } };
    expect((await run({ id: 'x' }, schema)).map((e) => e.path)).toEqual(['id']);
  });

  it('accepts a table whose `items` list an `id` column', async () => {
    const schema = { type: 'object', properties: { rows: { type: 'array', items: { id: { control: 'code.editor' } } } } };
    expect(await run({ rows: [{ id: '1' }] }, schema)).toEqual([]);
  });

  it('rejects a schema with an empty enum', async () => {
    await expect(run({ v: 'x' }, { type: 'object', properties: { v: { enum: [] } } })).rejects.toThrow();
  });

  it.each(['http://json-schema.org/schema#', 'http://json-schema.org/draft-07/schema#'])('accepts `$schema` %s', async ($schema) => {
    expect((await run({ v: 1 }, { $schema, type: 'object', properties: { v: { type: 'string' } } })).map((e) => e.path)).toEqual(['v']);
  });

  it('reports a missing property with a non-identifier name', async () => {
    const errors = await run({}, { type: 'object', required: ['first name'] });
    expect(errors.map((e) => [e.path, e.message])).toEqual([['first name', "should have required property 'first name'"]]);
  });

  it('accepts patterns with escapes that are invalid in unicode mode', async () => {
    const schema = { type: 'object', properties: { v: { type: 'string', pattern: "^[\\d\\_\\'\\ ]+$" } } };
    expect(await run({ v: "1_' " }, schema)).toEqual([]);
    expect((await run({ v: 'a' }, schema)).map((e) => e.keyword)).toEqual(['pattern']);
  });
});
