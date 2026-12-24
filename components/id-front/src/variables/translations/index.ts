import qs from 'qs';
import _ from 'lodash/fp';
import getCookie from 'helpers/getCookie';
import setCookie from 'helpers/setCookie';
import deleteCookie from 'helpers/deleteCookie';
import { getConfig } from 'helpers/configLoader';
import readLanguageCode from './readLanguageCode';
import de from './de-DE';
import en from './en-GB';
import fr from './fr-FR';
import nl from './nl-NL';
import uk from './uk-UA';
import type { Translations } from './types';

export type Language = 'en' | 'uk' | 'fr' | 'de' | 'nl';

const translations: Record<Language, Translations> = { en, uk, fr, de, nl };

// Every other code gets English.
const languages: Record<string, Language | undefined> = { en: 'en', uk: 'uk', ua: 'uk', fr: 'fr', de: 'de', nl: 'nl' };

const deleteLangCookie = (): void => {
  deleteCookie('lang');
  // The cookie may have been set for the parent domain, which `deleteCookie` does not reach.
  setCookie('lang', '', -1);
};

// Keeps the cookie in its two-letter form and drops a value that is not a language code.
const readCookieLang = (): string | null => {
  const value = getCookie('lang');
  if (value === undefined) return null;

  const code = readLanguageCode(value);

  if (code !== value) {
    deleteLangCookie();
    if (code) setCookie('lang', code, 365);
  }

  return code;
};

const readConfigLang = (): string | null => {
  try {
    return readLanguageCode(getConfig()?.defaultLanguage);
  } catch {
    // Config not loaded yet, continue without default language
    return null;
  }
};

export const getQueryLangParam = (): string | null => {
  const savedLang = readCookieLang() || readConfigLang();

  if (savedLang) return savedLang;

  const queryLang = readLanguageCode(qs.parse(window.location.search, { ignoreQueryPrefix: true }).lang);

  if (queryLang) setCookie('lang', queryLang, 1);

  return queryLang;
};

// Evaluated once at import time, so a language change needs a page reload.
const language: Language = languages[getQueryLangParam() ?? ''] ?? 'en';

/** The two-letter code of the texts the default export returns. */
export const getLanguage = (): Language => language;

// `appName` is part of the signature but no longer selects a language.
const getTranslations: (appName?: string) => Translations = () => _.merge(translations.en, translations[language]) as Translations;

export default getTranslations;
