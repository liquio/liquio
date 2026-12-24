import { describe, expect, it } from 'vitest';

import de from './de-DE';
import en from './en-GB';
import fr from './fr-FR';
import nl from './nl-NL';
import uk from './uk-UA';

const flatten = (value: unknown, prefix = ''): string[] => {
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, child]) =>
    typeof child === 'object' && child !== null ? flatten(child, `${prefix}${key}.`) : [`${prefix}${key}`]
  );
};

const keysOf = (locale: unknown): Set<string> => new Set(flatten(locale));

const textOf = (locale: unknown, key: string): string | undefined =>
  key.split(/\.(.*)/s, 2).reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], locale) as string | undefined;
const placeholders = (text: string): string[] => (text.match(/{{\s*[\w.]+\s*}}/g) ?? []).map((p) => p.replace(/\s/g, '')).sort();

// Keys that no code reads. They may differ between the locales; every other key must be in all of them.
const unusedKeys = [
  'FAQ.TEXT2',
  'FAQ.TEXT4',
  'FAQ.TEXT5',
  'FAQ.TEXT7',
  'FAQ.TEXT8',
  'FAQ.TEXT10',
  'FAQ.TEXT11',
  'FAQ.TEXT13',
  'FAQ.TEXT14',
  'Footer.LabelFacebook',
  'Footer.LabelInstagram',
  'Footer.LabelTelegram',
  'Footer.LabelViber',
  'Footer.application',
  'Footer.catalog',
  'Footer.copyright',
  'Footer.emailLabel',
  'Footer.news',
  'Footer.phoneLabel',
  'Footer.platform',
  'Footer.questions',
  'Footer.social',
  'FooterBusiness.Address',
  'FooterBusiness.Back',
  'FooterBusiness.Copyring',
  'FooterBusiness.CopyringDetails',
  'FooterBusiness.CopyringInfo',
  'FooterBusiness.Email',
  'FooterBusiness.LabelLogoDiia',
  'FooterBusiness.Phone',
  'FooterBusiness.Subscribes',
  'Layout.DOWNLOAD_ORDER',
  'Layout.REGISTER_TITLE',
  'Layout.TEST_COURT_LIST',
  'Layout.TEST_MODE',
  'Layout.TITLE',
  'LoginPage.AlreadyHaveAcc',
  'LoginPage.BankIdLogo',
  'LoginPage.MdkEId',
  'LoginPage.alreadyHaveAcc',
  'Navigator.AltTextLogo',
  'Navigator.AltTextLogoDiia',
  'Navigator.AltTextLogoGrants',
  'Navigator.AriaTextLogo',
  'Navigator.ButtonLink',
  'SignForm.AriaLabelProgress',
  'SignForm.Error',
  'SignForm.QrCode',
  'SignForm.Success',
  'SignForm.noIPNFound',
  'SignForm.noIPNandEDRPOUFound',
];

const locales = { de, en, fr, nl, uk };
const allKeys = [...new Set(Object.values(locales).flatMap((locale) => flatten(locale)))];

describe('translation locales', () => {
  it('have the same keys, except the ones no code uses', () => {
    const differing = allKeys.filter((key) => Object.values(locales).some((locale) => !keysOf(locale).has(key)));
    expect(differing.sort()).toEqual([...unusedKeys].sort());
  });

  it('have the same placeholders for each key', () => {
    const mismatched = allKeys.filter((key) => {
      const found = Object.values(locales)
        .map((locale) => textOf(locale, key))
        .filter((text): text is string => text !== undefined)
        .map((text) => placeholders(text).join());
      return new Set(found).size > 1;
    });
    expect(mismatched).toEqual([]);
  });

  it('only contain string messages', () => {
    for (const locale of Object.values(locales)) {
      expect(flatten(locale).length).toBeGreaterThan(0);
      expect(flatten(locale).filter((key) => typeof textOf(locale, key) !== 'string')).toEqual([]);
    }
  });

  // Preserved: the non-English files declare `locale: 'en'`.
  it('declare locale "en" in every file', () => {
    expect(Object.values(locales).map((locale) => locale.locale)).toEqual(['en', 'en', 'en', 'en', 'en']);
  });
});
