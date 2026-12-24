import React from 'react';
import { render } from '@testing-library/react';
import { TranslatorProvider, translate } from 'react-translate';
import { describe, expect, it } from 'vitest';
import validateData from 'components/JsonSchema/helpers/validateData';
import deDE from 'translation/de-DE';
import enGB from 'translation/en-GB';
import frFR from 'translation/fr-FR';
import nlNL from 'translation/nl-NL';
import ukUA from 'translation/uk-UA';
import keySchema from './keySchema';

type Translate = (key: string, params?: Record<string, unknown>) => string;

// The translator the dialog gets: real translation files behind the real react-translate HOC
const getTranslator = (translations: Record<string, unknown>): Translate => {
  let translator: Translate | undefined;
  const Probe = translate('KeyListAdminPage')(({ t }: { t: Translate }) => {
    translator = t;
    return null;
  });

  render(
    <TranslatorProvider translations={translations}>
      <Probe />
    </TranslatorProvider>
  );

  return translator as Translate;
};

const getCheckValidErrors = (
  translations: Record<string, unknown>,
  type: string | undefined,
  data: Record<string, unknown>
) =>
  validateData(data, keySchema({ t: getTranslator(translations), type }))
    .filter(({ keyword }) => keyword === 'checkValid')
    .map(({ path, errorText }) => ({ path, errorText }));

describe.each([
  ['full', undefined],
  ['settings', 'settings']
])('keySchema, %s form', (_form, type) => {
  it.each([
    ['en', enGB, 'Required field'],
    ['uk', ukUA, "Обов'язкове поле"],
    ['de', deDE, 'Pflichtfeld'],
    ['fr', frFR, 'Champ obligatoire'],
    ['nl', nlNL, 'Verplicht veld']
  ])('translates the required field message in %s', (_locale, translations, message) => {
    const errors = getCheckValidErrors(translations, type, { name: '' });

    expect(errors).toEqual([{ path: 'name', errorText: message }]);
  });

  it('accepts a filled name', () => {
    const errors = getCheckValidErrors(enGB, type, { name: 'Person' });

    expect(errors).toEqual([]);
  });
});
