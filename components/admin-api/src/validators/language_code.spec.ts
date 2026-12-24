import { validationResult } from 'express-validator';

import { CabinetMenuValidator } from './cabinet_menu';
import { LocalizationLanguageValidator } from './localization_language';
import { LocalizationTextValidator } from './localization_text';

const validate = async (chains: any, { body = {}, params = {} }: { body?: object; params?: object }) => {
  const req: any = { body, params, query: {} };
  for (const chain of chains) {
    await chain.run(req);
  }
  return validationResult(req)
    .array()
    .map((error: any) => error.path);
};

const menuItemId = '3f6c26d0-4bf3-11ea-b53a-b9dbc2be6c8d';
const languageValidator = new LocalizationLanguageValidator({});
const textValidator = new LocalizationTextValidator({});
const menuValidator = new CabinetMenuValidator({});

describe('language codes in request validators', () => {
  const requests: [string, string, (code: unknown) => Promise<string[]>][] = [
    ['language creation', 'code', (code) => validate(languageValidator.create(), { body: { code, name: {}, isActive: true } })],
    [
      'text creation',
      'localizationLanguageCode',
      (code) => validate(textValidator.create(), { body: { localizationLanguageCode: code, key: 'k', value: 'v' } }),
    ],
    [
      'cabinet menu item creation',
      'translations',
      (code) => validate(menuValidator.create(), { body: { order: 1, type: 'link', translations: { [code as string]: 'Name' } } }),
    ],
    [
      'cabinet menu item update',
      'translations',
      (code) => validate(menuValidator.update(), { params: { id: menuItemId }, body: { translations: { [code as string]: 'Name' } } }),
    ],
  ];

  describe.each(requests)('%s', (_name, field, run) => {
    it.each(['en', 'uk', 'ua'])('accepts %p', async (code) => {
      expect(await run(code)).toEqual([]);
    });

    it.each(['eng', 'en-GB', 'EN', '', 12])('rejects %p', async (code) => {
      expect(await run(code)).toEqual([field]);
    });
  });

  describe.each([
    ['creation', () => menuValidator.create(), { order: 1, type: 'link' }, {}],
    ['update', () => menuValidator.update(), {}, { id: menuItemId }],
  ])('cabinet menu item %s', (_name, chains, body, params) => {
    it.each([{}, { translations: {} }])('accepts %p', async (translations) => {
      expect(await validate(chains(), { body: { ...body, ...translations }, params })).toEqual([]);
    });
  });

  it('keeps a language with a three-letter code deletable', async () => {
    expect(await validate(languageValidator.delete(), { params: { code: 'eng' } })).toEqual([]);
  });
});
