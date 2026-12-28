import { describe, expect, it, vi } from 'vitest';
import validateData from 'components/JsonSchema/helpers/validateData';
import deDE from '../../../../../../translation/de-DE';
import enGB from '../../../../../../translation/en-GB';
import frFR from '../../../../../../translation/fr-FR';
import nlNL from '../../../../../../translation/nl-NL';
// A relative path: admin-front resolves `translation/uk-UA` to its own file
import ukUA from '../../../../../../translation/uk-UA';
import builtInTexts from './builtInTexts.fixture';
import schema from './schema';
import { defaultSchema } from './separatedRegister';
import { defaultSchemaMulti } from './separatedRegisterMulti';

vi.mock('theme', () => ({ default: {} }));

type Translate = (key: string) => string;
type Schema = Record<string, unknown>;

const translator = (locale: unknown): Translate => {
  const texts = (locale as { Address?: Record<string, string> }).Address || {};
  return (key) => texts[key] ?? `Address.${key}`;
};

// Each variant adds a different set of texts
const variants = [
  {
    id: 'regionFields',
    name: 'fields of the region, a free-form street',
    recordsTree: false,
    withNamedObjects: null
  },
  {
    id: 'recordsTree',
    name: 'records tree, a street of named objects',
    recordsTree: true,
    withNamedObjects: true
  },
  {
    id: 'streetRegister',
    name: 'fields of the region, a street register',
    recordsTree: false,
    withNamedObjects: false
  }
] as const;

type Builder = [string, keyof typeof builtInTexts, (t: Translate) => Schema];

const builders: Builder[] = [
  ['schema', 'schema', (t) => schema({ required: true }, t)],
  ...variants.flatMap(({ id, name, ...params }): Builder[] => [
    [
      `defaultSchema, ${name}`,
      `defaultSchema.${id}`,
      (t) => defaultSchema({ stepName: 'step', hidden: false, ...params }, t)
    ],
    [
      `defaultSchemaMulti, ${name}`,
      `defaultSchemaMulti.${id}`,
      (t) =>
        defaultSchemaMulti({ stepName: 'step', addressName: 'home', hidden: false, ...params }, t)
    ]
  ])
];

const textFields = ['description', 'title', 'sample', 'errorText'];

const textsOf = (node: unknown): string[] =>
  node && typeof node === 'object'
    ? Object.entries(node).flatMap(([key, value]) =>
        textFields.includes(key) && typeof value === 'string' ? [value] : textsOf(value)
      )
    : [];

const withoutTexts = (node: unknown) =>
  JSON.parse(
    JSON.stringify(node, (key, value) =>
      textFields.includes(key) && typeof value === 'string' ? '' : value
    )
  );

describe.each(builders)('address %s', (_name, id, build) => {
  it('has no Cyrillic texts in English', () => {
    const texts = textsOf(build(translator(enGB)));

    expect(texts.length).toBeGreaterThan(0);
    expect(texts.filter((text) => /\p{Script=Cyrillic}/u.test(text))).toEqual([]);
  });

  it('is in Ukrainian the same as with the built-in texts', () => {
    expect(build(translator(ukUA))).toStrictEqual(builtInTexts[id]);
  });

  it.each([
    ['en-GB', enGB],
    ['de-DE', deDE],
    ['fr-FR', frFR],
    ['nl-NL', nlNL]
  ])('differs in %s from the Ukrainian one only in texts', (_file, locale) => {
    expect(withoutTexts(build(translator(locale)))).toEqual(withoutTexts(build(translator(ukUA))));
  });

  it.each([
    ['de-DE', deDE],
    ['fr-FR', frFR],
    ['nl-NL', nlNL]
  ])('has every text in %s', (_file, locale) => {
    const texts = textsOf(build(translator(locale)));

    expect(texts.filter((text) => text.includes('Address.'))).toEqual([]);
  });
});

describe('address validation messages in English', () => {
  const t = translator(enGB);
  const messagesOf = (data: Schema, jsonSchema: Schema) =>
    (
      validateData(data, jsonSchema as never) as unknown as {
        errorText?: string;
        keyword: string;
      }[]
    )
      .filter(({ keyword }) => keyword === 'checkValid')
      .map(({ errorText }) => errorText);

  const long = '12345678901';
  const tooLong = 'Can contain no more than 10 characters';
  const wrongIndex = 'Must contain 5 digits';

  it('are given for the records tree form', () => {
    const jsonSchema = schema({ required: true }, t);

    expect(messagesOf({ required: true, building: long, index: '123' }, jsonSchema)).toEqual([
      tooLong,
      wrongIndex
    ]);
  });

  it.each([
    [
      'defaultSchema',
      defaultSchema({ stepName: 'step', hidden: false }, t),
      { building: { building: long }, apt: { index: '123' } }
    ],
    [
      'defaultSchemaMulti',
      defaultSchemaMulti({ stepName: 'step', addressName: 'home', hidden: false }, t),
      { homeBuilding: { building: long }, homeApt: { index: '123' } }
    ]
  ])('are given by %s', (_name, jsonSchema, data) => {
    expect(messagesOf(data, jsonSchema)).toEqual([tooLong, wrongIndex]);
  });

  it.each([
    ['schema', schema({ required: true }, t), { required: true, building: '' }],
    ['defaultSchema', defaultSchema({ stepName: 'step', hidden: false }, t), { building: {} }]
  ])('have no Ukrainian text for an empty building number in %s', (_name, jsonSchema, data) => {
    const errors = validateData(data, jsonSchema as never) as unknown as { keyword: string }[];

    expect(errors.map(({ keyword }) => keyword)).toContain('required');
    expect(
      JSON.stringify(errors.map((error) => (error as { errorText?: string }).errorText))
    ).not.toMatch(/\p{Script=Cyrillic}/u);
  });
});
