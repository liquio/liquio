import { Sandbox } from '@liquio/back-core';

import { DocumentValidatorService } from './index';
import { ValidatorError } from './validator_error';
import { Keywords } from './keywords';
import { getConfig, getLog, setAppContext } from '../../lib/context';

setAppContext({ log: { save: jest.fn() } as any });

const schema = {
  type: 'object',
  properties: {
    page: {
      type: 'object',
      properties: {
        name: { type: 'string', pattern: '^[a-z]+$', control: 'text', calcTriggers: [] },
        kind: { type: 'string', enum: ['a', 'b'] },
        age: { type: 'integer', minimum: 18 },
        email: { type: 'string', format: 'email' },
        items: {
          type: 'array',
          items: { type: 'object', properties: { qty: { type: 'number' } }, required: ['qty'] },
        },
      },
      required: ['name'],
      additionalProperties: false,
    },
  },
  required: ['page'],
};

describe('ajv error shape via ValidatorError', () => {
  test('maps dataPath, first param value and message', () => {
    const e = new ValidatorError({ instancePath: '/a/b', params: { missingProperty: 'c', other: 1 }, message: 'm' });
    expect(e).toEqual({ dataPath: 'a.b', validationParam: 'c', message: 'm' });
  });
});

describe('ValidatorError ajv 6 wording', () => {
  test.each([
    ['minLength', { limit: 3 }, 'must NOT have fewer than 3 characters', 'should NOT be shorter than 3 characters'],
    ['maxLength', { limit: 5 }, 'must NOT have more than 5 characters', 'should NOT be longer than 5 characters'],
    ['contains', { minContains: 1 }, 'must contain at least 1 valid item(s)', 'should contain a valid item'],
    ['propertyNames', { propertyName: 'x' }, 'property name must be valid', "property name 'x' is invalid"],
    ['minItems', { limit: 2 }, 'must NOT have fewer than 2 items', 'should NOT have fewer than 2 items'],
    ['enum', { allowedValues: ['a'] }, 'must be equal to one of the allowed values', 'should be equal to one of the allowed values'],
    ['type', { type: 'string' }, 'must be string', 'should be string'],
  ])('%s', (keyword, params, message, expected) => {
    expect(new ValidatorError({ keyword, instancePath: '', params, message }).message).toBe(expected);
  });
});

describe('DocumentValidatorService ajv errors', () => {
  beforeEach(() => {
    setAppContext({ config: { register: {} } });
    new Sandbox({ ...getConfig(), getLog });
    Keywords.init();
  });

  const run = (data: any, s: any = schema) => new DocumentValidatorService(s, {}, {}).check(data, false);

  test('required at root', async () => {
    expect(await run({})).toEqual([{ dataPath: '', validationParam: 'page', message: "should have required property 'page'" }]);
  });

  test('required nested', async () => {
    expect(await run({ page: {} })).toEqual([{ dataPath: 'page', validationParam: 'name', message: "should have required property 'name'" }]);
  });

  test('type, pattern, enum, minimum', async () => {
    // Default ajv options stop at the first error.
    expect(await run({ page: { name: 'AB', kind: 'z', age: 5 } })).toEqual([
      { dataPath: 'page.name', validationParam: '^[a-z]+$', message: 'should match pattern "^[a-z]+$"' },
    ]);
    expect(await run({ page: { name: 'ab', kind: 'z' } })).toEqual([
      { dataPath: 'page.kind', validationParam: ['a', 'b'], message: 'should be equal to one of the allowed values' },
    ]);
    expect(await run({ page: { name: 'ab', age: 5 } })).toEqual([{ dataPath: 'page.age', validationParam: '>=', message: 'should be >= 18' }]);
    expect(await run({ page: { name: 'ab', age: 'x' } })).toEqual([
      { dataPath: 'page.age', validationParam: 'integer', message: 'should be integer' },
    ]);
  });

  test('array item dataPath', async () => {
    expect(await run({ page: { name: 'ab', items: [{ qty: 1 }, {}] } })).toEqual([
      { dataPath: 'page.items[1]', validationParam: 'qty', message: "should have required property 'qty'" },
    ]);
    expect(await run({ page: { name: 'ab', items: [{ qty: 'x' }] } })).toEqual([
      { dataPath: 'page.items[0].qty', validationParam: 'number', message: 'should be number' },
    ]);
  });

  test('additionalProperties and format', async () => {
    expect(await run({ page: { name: 'ab', extra: 1 } })).toEqual([
      { dataPath: 'page', validationParam: 'extra', message: 'should NOT have additional properties' },
    ]);
    expect(await run({ page: { name: 'ab', email: 'nope' } })).toEqual([
      { dataPath: 'page.email', validationParam: 'email', message: 'should match format "email"' },
    ]);
  });

  test('unknown keywords are ignored', async () => {
    const s = {
      type: 'object',
      calcTriggers: [{ target: 'x', calculate: '() => 1' }],
      properties: { x: { type: 'string', hidden: false, cleanWhenHidden: true, checkHidden: false, control: 'text', customThing: { a: 1 } } },
    };
    expect(await run({ x: 'ok' }, s)).toEqual([]);
    expect(await run({ x: 1 }, s)).toEqual([{ dataPath: 'x', validationParam: 'string', message: 'should be string' }]);
  });

  test('hidden boolean field errors are removed', async () => {
    const s = {
      type: 'object',
      properties: {
        page: {
          type: 'object',
          properties: { a: { type: 'string', hidden: true }, b: { type: 'string' } },
          required: ['a', 'b'],
        },
      },
    };
    // Only the first missing required property is reported, and it is hidden.
    expect(await run({ page: {} }, s)).toEqual([]);
    expect(await run({ page: { a: 'x' } }, s)).toEqual([{ dataPath: 'page', validationParam: 'b', message: "should have required property 'b'" }]);
    expect(await run({ page: { a: 1, b: 'x' } }, s)).toEqual([]);
  });

  test('hidden field inside array items', async () => {
    const s = {
      type: 'object',
      properties: {
        page: {
          type: 'object',
          properties: {
            list: { type: 'array', items: { type: 'object', properties: { a: { type: 'string', hidden: true } }, required: ['a'] } },
          },
        },
      },
    };
    expect(await run({ page: { list: [{}] } }, s)).toEqual([]);
  });
});
