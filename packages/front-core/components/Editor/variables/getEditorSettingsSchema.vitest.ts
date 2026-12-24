import { describe, expect, it } from 'vitest';

// Relative paths: admin-front resolves `translation/uk-UA` to its own file
import deDE from '../../../translation/de-DE';
import enGB from '../../../translation/en-GB';
import frFR from '../../../translation/fr-FR';
import nlNL from '../../../translation/nl-NL';
import ukUA from '../../../translation/uk-UA';
// The settings schema as it was when its texts were written into it
import previousSchema from './editorSettingsSchema.uk.vitest.json';
import getEditorSettingsSchema from './getEditorSettingsSchema';

const schemaIn = (texts: { JsonSchemaEditor: object }) => {
  const namespace = texts.JsonSchemaEditor as Record<string, string>;
  return getEditorSettingsSchema((key) => namespace[key] ?? `JsonSchemaEditor.${key}`);
};

const textsOf = (value: unknown): string[] => {
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, child]) =>
    ['name', 'description'].includes(key) && typeof child === 'string' ? [child] : textsOf(child)
  );
};

const withoutTexts = (schema: unknown) =>
  JSON.stringify(schema, (key, value) =>
    ['name', 'description'].includes(key) && typeof value === 'string' ? '' : value
  );

describe('getEditorSettingsSchema', () => {
  it('has no Cyrillic letters in English', () => {
    expect(JSON.stringify(schemaIn(enGB))).not.toMatch(/[\u0400-\u04FF]/);
    expect(textsOf(schemaIn(enGB))).not.toContainEqual(
      expect.stringContaining('JsonSchemaEditor.')
    );
  });

  it('keeps the Ukrainian texts', () => {
    expect(schemaIn(ukUA)).toEqual(previousSchema);
  });

  it('keeps property names, enum values and option ids in their order', () => {
    expect(withoutTexts(schemaIn(enGB))).toBe(withoutTexts(previousSchema));
  });

  it.each([
    ['de-DE', deDE],
    ['fr-FR', frFR],
    ['nl-NL', nlNL]
  ])('has a text for every key in %s', (_language, texts) => {
    const found = textsOf(schemaIn(texts));

    expect(found).toHaveLength(textsOf(previousSchema).length);
    found.forEach((text) => expect(text).not.toMatch(/^$|JsonSchemaEditor\./));
  });
});
