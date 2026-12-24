import moment from 'moment';
import 'moment/locale/uk';
import 'moment/locale/fr';
import 'moment/locale/de';
import 'moment/locale/nl';
import store from 'store';

import ukUA from 'translation/uk-UA';
import enGB from 'translation/en-GB';
import frFR from 'translation/fr-FR';
import deDE from 'translation/de-DE';
import nlNL from 'translation/nl-NL';
import plugins from 'plugins';
import handleTranslateText from 'helpers/handleTranslateText';
import {
  AppLanguage,
  getAppLanguage,
  getCurrentLanguageCode,
  getTranslationCandidates,
  pickLocalizedTexts,
  toAppLanguage,
} from 'helpers/localization';
import { getConfig } from 'core/helpers/configLoader';

type Texts = Record<string, unknown>;

const translations: Record<AppLanguage, Texts> = {
  en: enGB,
  uk: ukUA,
  de: deDE,
  fr: frFR,
  nl: nlNL
};

const isObject = (value: unknown): value is Texts =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// Returns a copy, later sources winning key by key. Lists (plural forms) are taken whole.
const mergeTexts = (...sources: unknown[]): Texts => {
  const result: Texts = {};

  sources.filter(isObject).forEach((source) => {
    Object.entries(source).forEach(([key, value]) => {
      if (isObject(value)) {
        result[key] = mergeTexts(result[key], value);
      } else {
        result[key] = Array.isArray(value) ? [...value] : value;
      }
    });
  });

  return result;
};

const getPluginTexts = (language: AppLanguage, defaultLanguage: AppLanguage): Texts =>
  plugins.reduce<Texts>((acc, plugin) => {
    const byLanguage: Partial<Record<AppLanguage, Texts>> = {};

    Object.entries(plugin.translations || {}).forEach(([code, texts]) => {
      const pluginLanguage = toAppLanguage(code);
      if (pluginLanguage) byLanguage[pluginLanguage] = texts;
    });

    return {
      ...acc,
      ...mergeTexts(byLanguage.en, byLanguage[defaultLanguage], byLanguage[language]),
    };
  }, {});

// The same object is served on every call, so that localization texts written into it later
// are seen by everything that was built from an earlier call.
const cache = new Map<string, Texts>();

let subscribed = false;
let isTriggered = false;

// Returns translations object based on current config and URL language
export default function getTranslations() {
  const config = getConfig();

  const defaultLanguage = toAppLanguage(config?.defaultLanguage) || 'en';
  const language = getAppLanguage(config?.defaultLanguage);

  moment.locale(language);
  document.documentElement.lang = language;

  const cacheKey = `${language}:${defaultLanguage}`;
  let texts = cache.get(cacheKey);

  if (!texts) {
    texts = {
      // every English key, so that none is shown as `Namespace.Key`
      ...mergeTexts(enGB, translations[language]),
      ...getPluginTexts(language, defaultLanguage),
      locale: translations[language].locale,
    };
    cache.set(cacheKey, texts);
  }

  const chosenTexts = texts;

  if (config.multiLanguage && !subscribed) {
    store.subscribe(() => {
      const state = store.getState() as unknown as { app: { localizationTexts?: unknown[] } };
      const { localizationTexts } = state.app;

      if (Array.isArray(localizationTexts) && localizationTexts.length && !isTriggered) {
        const selectedLanguageCode = getCurrentLanguageCode({ defaultLanguage: language });
        const preferredCandidates = getTranslationCandidates(selectedLanguageCode);
        const preparedTexts = pickLocalizedTexts(localizationTexts as never, preferredCandidates);
        handleTranslateText(preparedTexts, chosenTexts);
        isTriggered = true;
      }
    });
    subscribed = true;
  }

  return { ...chosenTexts };
}
