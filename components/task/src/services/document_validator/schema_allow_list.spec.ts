import { findPathsNotInSchema, getSchemaAllowListMode } from './schema_allow_list';
import { setAppContext, resetAppContext } from '../../lib/context';

const schema = {
  properties: {
    step: {
      properties: {
        field: { type: 'string' },
        register: { control: 'register' },
        related: { properties: { region: { control: 'register' }, city: { control: 'register' } } },
        files: { control: 'select.files' },
        address: { control: 'address' },
        open: { properties: { a: { type: 'string' } }, additionalProperties: true },
        union: { properties: { a: { type: 'string' } }, oneOf: [{}] },
      },
    },
    arr: {
      type: 'array',
      items: { properties: { col: { type: 'string' } } },
    },
  },
};

describe('findPathsNotInSchema', () => {
  const find = (properties: any[], limit?: number) => findPathsNotInSchema(schema, properties, limit);

  describe('accepted', () => {
    it.each([
      ['declared path', [{ path: 'step.field', value: 'x' }]],
      ['whole step value', [{ path: 'step', value: { field: 'x' } }]],
      ['array item field', [{ path: 'arr.0.col', value: 'x' }]],
      ['whole array value', [{ path: 'arr', value: [{ col: 'a' }, { col: 'b' }] }]],
      ['register record', [{ path: 'step.register', value: { id: 1, data: { anyKey: 1 }, stringified: '{}' } }]],
      [
        'related register with options',
        [{ path: 'step.related', value: { region: { id: 1, data: { x: 1 } }, propertiesHasOptions: { city: false } } }],
      ],
      ['files array', [{ path: 'step.files', value: [{ id: 'f', name: 'n', meta: { a: 1 } }] }]],
      ['address nested object', [{ path: 'step.address', value: { a: { b: { c: 1 } } } }]],
      ['additionalProperties true', [{ path: 'step.open', value: { extra: 1 } }]],
      ['union node', [{ path: 'step.union', value: { extra: 1 } }]],
      ['delete of declared path', [{ path: 'step.field', value: undefined }]],
    ])('%s', (_name, properties) => {
      expect(find(properties)).toEqual([]);
    });
  });

  describe('rejected', () => {
    it('unknown step', () => {
      expect(find([{ path: 'unknownStep', value: { a: 1 } }])).toEqual(['unknownStep']);
    });

    it('unknown field', () => {
      expect(find([{ path: 'step.unknown', value: 1 }])).toEqual(['step.unknown']);
    });

    it('unknown nested key in value', () => {
      expect(find([{ path: 'step', value: { field: 1, extra: 2 } }])).toEqual(['step.extra']);
    });

    it('non-numeric array index', () => {
      expect(find([{ path: 'arr.x.col', value: 1 }])).toEqual(['arr.x']);
    });

    it('unknown key in array row value', () => {
      expect(find([{ path: 'arr.0', value: { col: 1, bad: 2 } }])).toEqual(['arr.0.bad']);
    });

    it('unknown key in whole array value', () => {
      expect(find([{ path: 'arr', value: [{ col: 1 }, { bad: 2 }] }])).toEqual(['arr.1.bad']);
    });

    it('__proto__ step', () => {
      expect(find([{ path: '__proto__', value: 1 }])).toEqual(['__proto__']);
    });

    it('inherited key is not declared', () => {
      expect(find([{ path: 'step.toString', value: 1 }])).toEqual(['step.toString']);
    });

    it('delete of unknown path', () => {
      expect(find([{ path: 'nope.x' }])).toEqual(['nope']);
    });

    it('limits the result', () => {
      const value = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`bad${i}`, 1]));
      expect(find([{ path: 'step', value }])).toHaveLength(10);
    });

    it('never returns values', () => {
      const result = find([{ path: 'step', value: { bad: 'SECRET-VALUE' } }]);
      expect(JSON.stringify(result)).not.toContain('SECRET-VALUE');
    });
  });
});

describe('findPathsNotInSchema, language of a multilingual form', () => {
  const properties = { step: { properties: { field: { type: 'string' } } } };
  const multi = { multiLanguage: true, properties };
  const languages = [
    { path: 'lang', value: 'EN' },
    { path: 'languageCode', value: 'en' },
  ];

  it('accepts both language fields', () => {
    expect(findPathsNotInSchema(multi, languages)).toEqual([]);
  });

  it.each([
    ['multiLanguage is missing', { properties }],
    ['multiLanguage is false', { multiLanguage: false, properties }],
  ])('rejects both when %s', (_name, jsonSchema) => {
    expect(findPathsNotInSchema(jsonSchema, languages)).toEqual(['lang', 'languageCode']);
  });

  it.each([
    ['lang', 'eng'],
    ['lang', 'en'],
    ['lang', 'EN<script>'],
    ['lang', 'EN\n'],
    ['lang', null],
    ['lang', 1],
    ['lang', {}],
    ['lang', { x: 'EN' }],
    ['lang', ['EN']],
    ['languageCode', 'eng'],
    ['languageCode', 'EN'],
    ['languageCode', 'en<script>'],
    ['languageCode', {}],
    ['languageCode', ['en']],
  ])('rejects %s = %j', (path, value) => {
    expect(findPathsNotInSchema(multi, [{ path, value }])).toEqual([path]);
  });

  it.each(['lang', 'languageCode'])('rejects a path below %s and the field in a step', (name) => {
    const value = name === 'lang' ? 'EN' : 'en';
    expect(findPathsNotInSchema(multi, [{ path: `${name}.x`, value }])).toEqual([name]);
    expect(findPathsNotInSchema(multi, [{ path: `step.${name}`, value }])).toEqual([`step.${name}`]);
    expect(findPathsNotInSchema(multi, [{ path: 'step', value: { [name]: value } }])).toEqual([`step.${name}`]);
  });

  it.each(['lang', 'languageCode'])('accepts a delete of %s', (path) => {
    expect(findPathsNotInSchema(multi, [{ path }])).toEqual([]);
  });

  it('follows the schema for a field that the schema defines', () => {
    const jsonSchema = { multiLanguage: true, properties: { lang: { type: 'string' }, languageCode: { properties: { a: {} } } } };
    expect(findPathsNotInSchema(jsonSchema, [{ path: 'lang', value: 'anything' }])).toEqual([]);
    expect(findPathsNotInSchema(jsonSchema, [{ path: 'languageCode', value: { a: 1, b: 2 } }])).toEqual(['languageCode.b']);
  });
});

describe('findPathsNotInSchema, address with separate registers', () => {
  const plainNames = ['region', 'district', 'city', 'street', 'building', 'isPrivateHouse', 'apt'];
  const treeNames = ['ATU', 'street', 'building', 'isPrivateHouse', 'apt'];
  const allNames = [...new Set([...plainNames, ...treeNames])];
  const address = (recordsTree?: any, extra: object = {}) => ({ control: 'address', recordsTree, ...extra });
  const inStep = (properties: object) => ({ properties: { step: { properties }, other: { properties: { a: {} } } } });
  const writes = (names: string[], prefix = 'step') => names.map((name) => ({ path: `${prefix}.${name}`, value: 'x' }));
  const find = (jsonSchema: any, properties: any[]) => findPathsNotInSchema(jsonSchema, properties, 100);
  const rejected = (names: string[], prefix = 'step') => names.map((name) => `${prefix}.${name}`);

  describe.each([
    [false, plainNames],
    [true, treeNames],
  ])('recordsTree %s', (recordsTree, names) => {
    const jsonSchema = inStep({ address: address(recordsTree), field: { type: 'string' } });
    const others = allNames.filter((name) => !names.includes(name));

    it('accepts exactly its names as single paths', () => {
      expect(find(jsonSchema, writes(allNames))).toEqual(rejected(others));
    });

    it('accepts paths below them and their delete', () => {
      const properties = names.flatMap((name) => [{ path: `step.${name}.index`, value: '1' }, { path: `step.${name}` }]);
      expect(find(jsonSchema, properties)).toEqual([]);
    });

    it('accepts exactly its names in a whole step object', () => {
      const value = Object.fromEntries([...allNames, 'field', 'bad'].map((name) => [name, { any: 1 }]));
      expect(find(jsonSchema, [{ path: 'step', value }]).sort()).toEqual(rejected([...others, 'bad']).sort());
    });
  });

  it.each([undefined, null, 'false'])('rejects the plain names when recordsTree is %j', (recordsTree) => {
    expect(find(inStep({ address: address(recordsTree) }), writes(allNames))).toEqual(rejected(allNames));
  });

  it('prefixes the names with the control name when an object has two addresses', () => {
    const jsonSchema = inStep({ home: address(false), work: address(true) });
    const accepted = [
      { path: 'step.homeRegion', value: {} },
      { path: 'step.homeIsPrivateHouse', value: [] },
      { path: 'step.workATU', value: {} },
      { path: 'step.workApt.index', value: '1' },
    ];
    expect(find(jsonSchema, accepted)).toEqual([]);
    const names = ['region', 'otherRegion', 'homeATU', 'workRegion', 'apt'];
    expect(find(jsonSchema, writes(names))).toEqual(rejected(names));
  });

  it('prefixes the names when the second address has no recordsTree', () => {
    const jsonSchema = inStep({ home: address(false), work: address() });
    expect(find(jsonSchema, writes(['homeRegion', 'region', 'workRegion']))).toEqual(['step.region', 'step.workRegion']);
  });

  it('accepts the names only next to the control', () => {
    const jsonSchema = inStep({ address: address(false) });
    expect(find(jsonSchema, writes(['region'], 'other'))).toEqual(['other.region']);
    expect(find(jsonSchema, [{ path: 'region', value: 'x' }])).toEqual(['region']);
  });

  it('accepts an address inside a list of objects in its row only', () => {
    const jsonSchema = inStep({ list: { type: 'array', items: { properties: { address: address(false) } } } });
    expect(find(jsonSchema, writes(['list.0.region', 'list.1.apt.apt']))).toEqual([]);
    expect(find(jsonSchema, [{ path: 'step.list', value: [{ region: {} }, { city: {} }] }])).toEqual([]);
    expect(find(jsonSchema, writes(['region', 'list.region']))).toEqual(rejected(['region', 'list.region']));
  });

  it('accepts the fields of the control properties and of inject entries without a dot', () => {
    const jsonSchema = inStep({
      home: address(false, {
        properties: { note: { type: 'string' }, extra: { properties: { a: {} } } },
        inject: [
          { position: 'region', control: { floor: { type: 'string' } } },
          { position: 'building.korpus', control: { entrance: { type: 'string' } } },
        ],
      }),
      work: address(false),
    });
    expect(find(jsonSchema, writes(['note', 'extra.a', 'floor', 'homeBuilding.entrance']))).toEqual([]);
    expect(find(jsonSchema, writes(['entrance', 'extra.b', 'homeNote']))).toEqual(rejected(['entrance', 'extra.b', 'homeNote']));
  });

  it('follows the schema for a field that the schema defines', () => {
    const jsonSchema = inStep({ address: address(false), apt: { properties: { a: {} } } });
    expect(find(jsonSchema, writes(['apt.a', 'apt.b']))).toEqual(['step.apt.b']);
  });

  it('ignores a malformed inject', () => {
    const jsonSchema = inStep({ address: address(false, { inject: [null, { control: { a: {} } }, { position: 'x', control: null }] }) });
    expect(find(jsonSchema, writes(['region', 'a']))).toEqual(['step.a']);
  });

  describe('security', () => {
    const unsafe = ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty'];

    it.each([false, true])('rejects unsafe and inherited names next to an address, recordsTree %s', (recordsTree) => {
      expect(find(inStep({ address: address(recordsTree) }), writes(unsafe))).toEqual(rejected(unsafe));
    });

    it('rejects unsafe names listed by the control properties or inject', () => {
      const jsonSchema = inStep({
        address: address(false, {
          properties: JSON.parse('{"__proto__":{},"constructor":{}}'),
          inject: [{ position: 'region', control: JSON.parse('{"prototype":{},"__proto__":{}}') }],
        }),
      });
      const names = ['__proto__', 'constructor', 'prototype'];
      expect(find(jsonSchema, writes(names))).toEqual(rejected(names));
      const value = JSON.parse('{"__proto__":1,"constructor":1}');
      expect(find(jsonSchema, [{ path: 'step', value }])).toEqual(rejected(['__proto__', 'constructor']));
    });

    it('rejects unsafe and inherited names when a control has such a name', () => {
      const jsonSchema = inStep({ constructor: address(false), toString: address(false) });
      const names = ['__proto__', 'prototype', 'hasOwnProperty', 'region'];
      expect(find(jsonSchema, writes(names))).toEqual(rejected(names));
      expect(find(jsonSchema, writes(['constructorRegion', 'toStringApt']))).toEqual([]);
    });

    it.each(['constructor', '__proto__'])('follows the schema for the path of a control named %s', (name) => {
      const jsonSchema = inStep(JSON.parse(`{"${name}":{"control":"address","recordsTree":false}}`));
      const others = ['__proto__', 'constructor', 'prototype'].filter((other) => other !== name);
      expect(find(jsonSchema, writes([name, 'region', ...others]))).toEqual(rejected(others));
    });
  });
});

describe('findPathsNotInSchema, cost of large saves', () => {
  // Counts how often `control` of the fields next to the address is read.
  const countingSchema = () => {
    const counter = { reads: 0 };
    const field = (control: string, extra: object = {}) =>
      Object.defineProperty({ ...extra }, 'control', {
        enumerable: true,
        get: () => {
          counter.reads++;
          return control;
        },
      });
    const fields = () => ({ address: field('address', { recordsTree: false }), text: field('text') });
    const properties = { step: { properties: fields() }, list: { type: 'array', items: { properties: fields() } } };
    return { counter, jsonSchema: { properties } };
  };

  const unknownKeys = (size: number) => ({ path: 'step', value: Object.fromEntries(Array.from({ length: size }, (_, i) => [`k${i}`, 1])) });
  const rows = (size: number) => ({ path: 'list', value: Array.from({ length: size }, () => ({ apt: '1' })) });

  it.each([
    ['unknown keys in a step', unknownKeys],
    ['rows with an address field', rows],
  ])('reads the fields of an object the same number of times for 10 and 10,000 %s', (_name, write) => {
    const reads = [10, 10000].map((size) => {
      const { counter, jsonSchema } = countingSchema();
      findPathsNotInSchema(jsonSchema, [write(size)], 100000);
      return counter.reads;
    });
    expect(reads[0]).toBeGreaterThan(0);
    expect(reads[1]).toBe(reads[0]);
  });

  it('stops looking up keys when the limit is reached', () => {
    const lookedUp: string[] = [];
    const properties = new Proxy(
      { field: { type: 'string' } },
      {
        getOwnPropertyDescriptor: (target, key) => {
          lookedUp.push(String(key));
          return Reflect.getOwnPropertyDescriptor(target, key);
        },
      },
    );
    const value = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`bad${i}`, 1]));
    const result = findPathsNotInSchema({ properties: { step: { properties } } }, [{ path: 'step', value }], 3);
    expect(result).toEqual(['step.bad0', 'step.bad1', 'step.bad2']);
    expect(lookedUp.filter((key) => key.startsWith('bad'))).toEqual(['bad0', 'bad1', 'bad2']);
  });
});

describe('getSchemaAllowListMode', () => {
  afterAll(() => {
    resetAppContext();
  });

  afterEach(() => {
    setAppContext({ config: {} });
  });

  it('defaults to enforce', () => {
    setAppContext({ config: {} });
    expect(getSchemaAllowListMode()).toBe('enforce');
  });

  it('falls back to enforce for unknown values', () => {
    setAppContext({ config: { documents: { schemaAllowList: 'bogus' } } });
    expect(getSchemaAllowListMode()).toBe('enforce');
  });

  it.each(['log', 'off'])('returns %s when configured', (mode) => {
    setAppContext({ config: { documents: { schemaAllowList: mode } } });
    expect(getSchemaAllowListMode()).toBe(mode);
  });
});
