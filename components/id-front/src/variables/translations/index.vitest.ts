import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import _ from 'lodash/fp';

import de from './de-DE';
import en from './en-GB';
import fr from './fr-FR';
import nl from './nl-NL';
import uk from './uk-UA';

type Module = typeof import('./index');

interface Setup {
  cookie?: string;
  configLang?: string | 'throw';
  search?: string;
}

const mocks = {
  getCookie: vi.fn<(name: string) => string | undefined>(),
  setCookie: vi.fn(),
  deleteCookie: vi.fn(),
  getConfig: vi.fn(),
};

// `chosenLanguage` is computed when the module is first imported, so every test loads a fresh copy.
const load = async ({ cookie, configLang, search = '' }: Setup = {}): Promise<Module> => {
  vi.resetModules();
  mocks.getCookie.mockReturnValue(cookie);
  mocks.getConfig.mockImplementation(() => {
    if (configLang === 'throw') throw new Error('Configuration not loaded');
    return configLang === undefined ? {} : { defaultLanguage: configLang };
  });
  vi.doMock('helpers/getCookie', () => ({ default: mocks.getCookie }));
  vi.doMock('helpers/setCookie', () => ({ default: mocks.setCookie }));
  vi.doMock('helpers/deleteCookie', () => ({ default: mocks.deleteCookie }));
  vi.doMock('helpers/configLoader', () => ({ getConfig: mocks.getConfig }));
  window.history.replaceState(null, '', `/${search}`);
  return import('./index');
};

describe('translations/index', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((mock) => mock.mockReset());
  });

  afterEach(() => {
    vi.doUnmock('helpers/getCookie');
    vi.doUnmock('helpers/setCookie');
    vi.doUnmock('helpers/deleteCookie');
    vi.doUnmock('helpers/configLoader');
    window.history.replaceState(null, '', '/');
  });

  describe('getQueryLangParam', () => {
    it('prefers the lang cookie', async () => {
      const { getQueryLangParam } = await load({ cookie: 'fr', configLang: 'en', search: '?lang=uk' });
      expect(getQueryLangParam()).toBe('fr');
      expect(mocks.setCookie).not.toHaveBeenCalled();
      expect(mocks.deleteCookie).not.toHaveBeenCalled();
    });

    it('falls back to config.defaultLanguage when there is no cookie', async () => {
      const { getQueryLangParam } = await load({ configLang: 'en', search: '?lang=uk' });
      expect(getQueryLangParam()).toBe('en');
      expect(mocks.setCookie).not.toHaveBeenCalled();
    });

    it('uses the ?lang query parameter and stores it in a one-day cookie', async () => {
      const { getQueryLangParam } = await load({ search: '?foo=1&lang=ua' });
      expect(getQueryLangParam()).toBe('ua');
      expect(mocks.setCookie).toHaveBeenCalledWith('lang', 'ua', 1);
    });

    it('stores ?lang=uk-UA as "uk"', async () => {
      const { getQueryLangParam } = await load({ search: '?lang=uk-UA' });
      expect(getQueryLangParam()).toBe('uk');
      expect(mocks.setCookie).toHaveBeenCalledWith('lang', 'uk', 1);
    });

    it.each([
      ['en-GB', 'en'],
      ['uk_UA', 'uk'],
      ['FR', 'fr'],
    ])('reads the cookie "%s" as "%s" and saves it in that form', async (cookie, code) => {
      const { getQueryLangParam } = await load({ cookie });
      expect(getQueryLangParam()).toBe(code);
      expect(mocks.setCookie).toHaveBeenCalledWith('lang', code, 365);
    });

    it.each(['eng', 'bpmn', ''])('deletes the invalid cookie "%s" and uses the next source', async (cookie) => {
      const { getQueryLangParam } = await load({ cookie, configLang: 'fr' });
      expect(getQueryLangParam()).toBe('fr');
      expect(mocks.deleteCookie).toHaveBeenCalledWith('lang');
      // expires the parent-domain cookie too
      expect(mocks.setCookie).toHaveBeenCalledWith('lang', '', -1);
    });

    it('skips an invalid config.defaultLanguage', async () => {
      const { getQueryLangParam } = await load({ configLang: 'eng', search: '?lang=fr' });
      expect(getQueryLangParam()).toBe('fr');
    });

    it('survives getConfig() throwing because the config is not loaded', async () => {
      const { getQueryLangParam } = await load({ configLang: 'throw', search: '?lang=fr' });
      expect(getQueryLangParam()).toBe('fr');
    });

    it.each(['', '?foo=1', '?lang=', '?lang=eng', '?lang[]=x', '?lang[a]=b', '?lang=fr&lang=uk'])(
      'returns null and writes no cookie for the query "%s"',
      async (search) => {
        const { getQueryLangParam } = await load({ search });
        expect(getQueryLangParam()).toBeNull();
        expect(mocks.setCookie).not.toHaveBeenCalled();
      },
    );
  });

  describe('default export', () => {
    it.each([
      ['en', en, 'en'],
      ['uk', uk, 'uk'],
      ['ua', uk, 'uk'],
      ['fr', fr, 'fr'],
      ['de', de, 'de'],
      ['nl', nl, 'nl'],
    ])('returns the texts of the language "%s"', async (cookie, texts, language) => {
      const { default: getTranslations, getLanguage } = await load({ cookie });
      expect(getTranslations('liquio')).toEqual(_.merge(en, texts));
      expect(getLanguage()).toBe(language);
    });

    it('gives Ukrainian for a configured "uk-UA"', async () => {
      const { default: getTranslations, getLanguage } = await load({ configLang: 'uk-UA' });
      expect(getTranslations()).toEqual(_.merge(en, uk));
      expect(getLanguage()).toBe('uk');
    });

    it.each([
      ['de-DE', de, 'de'],
      ['nl-NL', nl, 'nl'],
    ])('returns the texts for a configured "%s"', async (configLang, texts, language) => {
      const { default: getTranslations, getLanguage } = await load({ configLang });
      expect(getTranslations()).toEqual(_.merge(en, texts));
      expect(getLanguage()).toBe(language);
    });

    it.each(['en-GB', 'es', 'xx', '', undefined])('returns English for the language "%s"', async (cookie) => {
      const { default: getTranslations, getLanguage } = await load({ cookie });
      expect(getTranslations()).toEqual(en);
      expect(getLanguage()).toBe('en');
    });

    it('does not select a language from the app name', async () => {
      const { default: getTranslations } = await load({ configLang: 'throw' });
      expect(getTranslations('bpmn')).toEqual(en);
    });

    it('shows the English text for a key the chosen language lacks', async () => {
      const { default: getTranslations } = await load({ cookie: 'uk' });
      const result = getTranslations() as unknown as typeof en;
      expect(result.FAQ.TEXT2).toBe(en.FAQ.TEXT2);
      expect(result.App.PageNotFound).toBe(uk.App.PageNotFound);
      expect(uk.App.PageNotFound).not.toBe(en.App.PageNotFound);
    });

    it('does not mutate the locale objects', async () => {
      const before = JSON.stringify([en, uk, fr, de, nl]);
      const { default: getTranslations } = await load({ cookie: 'uk' });
      getTranslations('bpmn');
      expect(JSON.stringify([en, uk, fr, de, nl])).toBe(before);
    });

    it('lets the query string choose the language end to end', async () => {
      const { default: getTranslations } = await load({ search: '?lang=fr' });
      expect(getTranslations('liquio')).toEqual(_.merge(en, fr));
    });
  });
});
