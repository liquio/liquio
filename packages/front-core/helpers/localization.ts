import config from 'config';
import { getQueryLangParam } from 'actions/auth';
import readLanguageCode from 'helpers/readLanguageCode';

// `ua` is accepted as an old name of Ukrainian.
export const normalizeCode = (code: unknown): string | null => {
  const languageCode = readLanguageCode(code);
  return languageCode === 'ua' ? 'uk' : languageCode;
};

export type AppLanguage = 'en' | 'uk' | 'de' | 'fr' | 'nl';

const appLanguages: readonly string[] = ['en', 'uk', 'de', 'fr', 'nl'];

// The language of the interface texts that a code stands for, if the apps have it.
export const toAppLanguage = (code: unknown): AppLanguage | null => {
  const languageCode = normalizeCode(code);
  return languageCode && appLanguages.includes(languageCode) ? (languageCode as AppLanguage) : null;
};

export const getAppLanguage = (defaultLanguage?: string): AppLanguage =>
  toAppLanguage(getQueryLangParam()) || toAppLanguage(defaultLanguage) || 'en';

export const getCurrentLanguageCode = ({
  defaultLanguage = config?.defaultLanguage,
  fallbackLanguage = 'en'
}: { defaultLanguage?: string; fallbackLanguage?: string } = {}): string =>
  normalizeCode(getQueryLangParam()) ||
  normalizeCode(defaultLanguage) ||
  normalizeCode(fallbackLanguage) ||
  'en';

export const getTranslationCandidates = (languageCode: unknown): string[] => {
  const readable = normalizeCode(languageCode);
  const normalized = readable || 'en';
  const candidates = readable ? [languageCode as string, normalized] : [normalized];

  switch (normalized) {
    case 'uk':
      candidates.push('uk-UA', 'uk', 'ua');
      break;
    case 'en':
      candidates.push('en-GB');
      break;
    case 'nl':
      candidates.push('nl-NL');
      break;
    case 'fr':
      candidates.push('fr-FR');
      break;
    case 'de':
      candidates.push('de-DE');
      break;
    default:
      break;
  }

  return [...new Set(candidates)];
};

const getLanguageCodeRank = (preferredCandidates: string[] = []): Map<string, number> => {
  const fallbackCandidates = ['en', 'en-GB', 'uk', 'ua', 'uk-UA'];
  const orderedCodes = [...preferredCandidates, ...fallbackCandidates];

  return orderedCodes.reduce((acc, code, index) => {
    const normalized = normalizeCode(code) || String(code || '').toLowerCase();
    if (!acc.has(normalized)) {
      acc.set(normalized, index);
    }
    return acc;
  }, new Map<string, number>());
};

interface LocalizationText {
  key?: string;
  value?: unknown;
  localizationLanguageCode?: string;
}

export const pickLocalizedTexts = (
  localizationTexts: LocalizationText[] = [],
  preferredCandidates: string[] = []
): Array<{ key: string; value: string }> => {
  if (!Array.isArray(localizationTexts) || !localizationTexts.length) return [];

  const rankByCode = getLanguageCodeRank(preferredCandidates);
  const byKey = new Map<string, { key: string; value: string; rank: number }>();

  localizationTexts.forEach((item) => {
    const key = item?.key;
    const value = item?.value;
    const languageCode = item?.localizationLanguageCode;

    if (!key || typeof value !== 'string') return;

    const normalizedCode = normalizeCode(languageCode) || String(languageCode || '').toLowerCase();
    const rank = rankByCode.has(normalizedCode) ? (rankByCode.get(normalizedCode) as number) : Number.MAX_SAFE_INTEGER;

    const existing = byKey.get(key);

    if (!existing || rank < existing.rank) {
      byKey.set(key, { key, value, rank });
    }
  });

  return Array.from(byKey.values()).map(({ key, value }) => ({ key, value }));
};

export const isLocalizationKey = (value: unknown): boolean => {
  if (typeof value !== 'string') return false;
  return /^[A-Z0-9_]+$/.test(value) && value.includes('_');
};

export const isMissingTranslationValue = (translatedValue: unknown, key: string): boolean => {
  if (typeof translatedValue !== 'string') return true;

  const normalized = translatedValue.trim();

  if (!normalized) return true;
  if (normalized === key) return true;
  if (normalized.endsWith(`.${key}`)) return true;

  return false;
};

export const resolveLocalizationText = (
  value: unknown,
  {
    localizationTexts = [],
    t = null,
    defaultLanguage = config?.defaultLanguage,
    fallbackLanguage = 'en'
  }: {
    localizationTexts?: LocalizationText[];
    t?: ((key: string) => string) | null;
    defaultLanguage?: string;
    fallbackLanguage?: string;
  } = {}
): unknown => {
  if (typeof value !== 'string') return value;

  const selectedLanguageCode = getCurrentLanguageCode({ defaultLanguage, fallbackLanguage });
  const preparedTexts = pickLocalizedTexts(localizationTexts, getTranslationCandidates(selectedLanguageCode));
  const textsByKey = preparedTexts.reduce<Record<string, string>>((acc, item) => {
    if (item?.key && typeof item?.value === 'string') {
      acc[item.key] = item.value;
    }
    return acc;
  }, {});

  return value.replace(/[A-Z0-9]+(?:_[A-Z0-9]+)+/g, (key) => {
    if (!isLocalizationKey(key)) return key;

    const translatedByStatic = typeof t === 'function' ? t(key) : null;

    if (!isMissingTranslationValue(translatedByStatic, key)) {
      return translatedByStatic as string;
    }

    return textsByKey[key] || key;
  });
};
