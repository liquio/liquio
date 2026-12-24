import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getQueryLangParam, requestUserInfo, setCurrentLanguage } from 'actions/auth';
import getCookie from 'helpers/getCookie';
import { getAppLanguage, getCurrentLanguageCode } from 'helpers/localization';

const { get } = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('core/helpers/configLoader', () => ({ getConfig: () => ({}) }));
vi.mock('services/api', () => ({ get, post: vi.fn(), put: vi.fn(), del: vi.fn() }));
vi.mock('store', () => ({ default: { getState: () => ({}), subscribe: () => {} }, history: {} }));

const setQuery = (search: string) => window.history.replaceState({}, '', `/${search}`);
const setLangCookie = (value: string) => {
  document.cookie = `lang=${value}; path=/`;
};

beforeEach(() => {
  setQuery('');
  localStorage.clear();
  document.cookie = 'lang=; expires=Thu, 01 Jan 1970 00:00:01 GMT; path=/';
  get.mockReset().mockResolvedValue({});
});

const inputs: [string, string | null][] = [
  ['en', 'en'],
  ['EN', 'en'],
  ['ua', 'ua'],
  ['en-GB', 'en'],
  ['uk_UA', 'uk'],
  ['eng', null],
  ['ukr', null],
  ['', null]
];

describe('reading a language code', () => {
  it.each(inputs)('reads "%s" from the address as %s', (input, code) => {
    setQuery(`?lang=${input}`);

    expect(getQueryLangParam()).toBe(code);
    expect(localStorage.getItem('lang')).toBe(code);
    expect(getCookie('lang')).toBe(code ?? undefined);
  });

  it('ignores a list in the address', () => {
    localStorage.setItem('lang', 'de');
    setQuery('?lang[]=en&lang[]=fr');

    expect(getQueryLangParam()).toBe('de');
    expect(localStorage.getItem('lang')).toBe('de');
  });

  it.each(inputs)('reads "%s" from the storage as %s', (input, code) => {
    localStorage.setItem('lang', input);

    expect(getQueryLangParam()).toBe(code);
    expect(localStorage.getItem('lang')).toBe(code);
  });

  it.each(inputs)('reads "%s" from the cookie as %s', (input, code) => {
    setLangCookie(input);

    expect(getQueryLangParam()).toBe(code);
    expect(getCookie('lang')).toBe(code ?? undefined);
  });

  it.each(inputs)('reads "%s" from the config as %s', (input, code) => {
    const known = code === 'ua' ? 'uk' : code;

    expect(getCurrentLanguageCode({ defaultLanguage: input })).toBe(known ?? 'en');
    expect(getAppLanguage(input)).toBe(known ?? 'en');
  });

  it('gives English when nothing is set', () => {
    expect(getCurrentLanguageCode()).toBe('en');
  });

  it.each([
    ['uk', 'uk'],
    [undefined, 'en']
  ])('passes over a stored "eng" with default %s', (defaultLanguage, language) => {
    localStorage.setItem('lang', 'eng');

    expect(getAppLanguage(defaultLanguage)).toBe(language);
  });
});

describe('setCurrentLanguage', () => {
  it('leaves the saved language alone for an invalid code', () => {
    localStorage.setItem('lang', 'de');
    setLangCookie('de');
    const dispatch = vi.fn();

    setCurrentLanguage('eng')(dispatch);

    expect(localStorage.getItem('lang')).toBe('de');
    expect(getCookie('lang')).toBe('de');
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe('requestUserInfo', () => {
  it.each([
    ['de', 'auth/me?lang=de'],
    [null, 'auth/me']
  ])('with language %s requests %s', async (language, url) => {
    localStorage.setItem('token', 'token');
    if (language) localStorage.setItem('lang', language);

    await requestUserInfo()(vi.fn());

    expect(get).toHaveBeenCalledWith(url, 'REQUEST_USER_INFO', expect.any(Function));
  });
});
