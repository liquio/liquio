import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import moment from 'moment';
import { translate, TranslatorProvider } from 'react-translate';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Texts = Record<string, Record<string, unknown>>;

const state = vi.hoisted(() => ({
  config: {} as { defaultLanguage?: string; multiLanguage?: boolean },
  language: null as string | null,
  plugins: [] as { translations: Record<string, Record<string, unknown>> }[],
  localizationTexts: [] as unknown[],
  listeners: [] as (() => void)[]
}));

vi.mock('core/helpers/configLoader', () => ({ getConfig: () => state.config }));
vi.mock('actions/auth', () => ({ getQueryLangParam: () => state.language }));
vi.mock('plugins', () => ({ default: state.plugins }));
vi.mock('store', () => ({
  default: {
    subscribe: (listener: () => void) => state.listeners.push(listener),
    getState: () => ({ app: { localizationTexts: state.localizationTexts } })
  }
}));

const load = async () => (await import('translation')).default as () => Texts;
const locale = async (name: string): Promise<Texts> =>
  (await import(/* @vite-ignore */ `translation/${name}`)).default;

const translated = (texts: Texts, namespace: string, key: string) => {
  const Text = translate(namespace)(({ t }: { t: (name: string) => string }) => <p>{t(key)}</p>);
  render(
    <TranslatorProvider translations={texts}>
      <Text />
    </TranslatorProvider>
  );
  const text = screen.getByRole('paragraph').textContent;
  cleanup();
  return text;
};

beforeEach(() => {
  vi.resetModules();
  vi.doUnmock('translation/de-DE');
  state.config = {};
  state.language = null;
  state.plugins.length = 0;
  state.localizationTexts = [];
  state.listeners.length = 0;
  document.documentElement.lang = '';
});

const rows = [
  ['en', 'en-GB', 'en'],
  ['uk', 'uk-UA', 'uk'],
  ['ua', 'uk-UA', 'uk'],
  ['de', 'de-DE', 'de'],
  ['fr', 'fr-FR', 'fr'],
  ['nl', 'nl-NL', 'nl']
];

describe('getTranslations', () => {
  it.each(rows)('serves %s with the texts of %s', async (code, file, language) => {
    state.language = code;
    const texts = (await load())();

    expect(texts.App.PageNotFound).toBe((await locale(file)).App.PageNotFound);
    expect(moment.locale()).toBe(language);
    expect(document.documentElement.lang).toBe(language);
  });

  it.each([
    ['es', 'uk', 'uk-UA', 'uk'],
    ['es', undefined, 'en-GB', 'en'],
    [null, 'es', 'en-GB', 'en'],
    [null, undefined, 'en-GB', 'en'],
    [null, 'uk-UA', 'uk-UA', 'uk'],
    [null, 'fr-FR', 'fr-FR', 'fr']
  ])('serves code %s with default %s as %s', async (code, defaultLanguage, file, language) => {
    state.language = code as string | null;
    state.config = { defaultLanguage: defaultLanguage as string | undefined };
    const texts = (await load())();

    expect(texts.App.PageNotFound).toBe((await locale(file as string)).App.PageNotFound);
    expect(moment.locale()).toBe(language);
    expect(document.documentElement.lang).toBe(language);
  });

  it.each([
    ['nl', 'maart'],
    ['fr', 'mars']
  ])('names months of %s in that language', async (code, month) => {
    state.language = code;
    (await load())();

    expect(moment('2024-03-01').format('MMMM')).toBe(month);
  });

  it('shows the English text for keys and namespaces missing in the chosen language', async () => {
    vi.doMock('translation/de-DE', async () => {
      const real = (await vi.importActual<{ default: Texts }>('translation/de-DE')).default;
      const app = { ...real.App };
      const texts: Texts = { ...real, App: app };
      delete app.PageNotFound;
      delete texts.EJV;
      return { default: texts };
    });
    state.language = 'de';
    const texts = (await load())();
    const english = await locale('en-GB');
    const german = (await vi.importActual<{ default: Texts }>('translation/de-DE')).default;

    expect(texts.App.PageNotFound).toBe(english.App.PageNotFound);
    expect(texts.App.SwitchUser).toBe(german.App.SwitchUser);
    expect(texts.EJV).toEqual(english.EJV);
  });

  it('keeps the key of a text that no language has', async () => {
    state.language = 'de';
    const texts = (await load())();

    expect(translated(texts, 'App', 'NoSuchKey')).toBe('App.NoSuchKey');
  });

  it('takes a list of plural forms whole from the chosen language', async () => {
    // Shorter than the English list, so that merging item by item would show
    vi.doMock('translation/de-DE', async () => {
      const real = (await vi.importActual<{ default: Texts }>('translation/de-DE')).default;
      return { default: { ...real, EJV: { ...real.EJV, ShouldBeLessThan: ['Nur eine Form'] } } };
    });
    state.language = 'de';
    const texts = (await load())();

    expect((await locale('en-GB')).EJV.ShouldBeLessThan).toHaveLength(2);
    expect(texts.EJV.ShouldBeLessThan).toEqual(['Nur eine Form']);
  });

  it('writes localization texts into every result without touching the locale files', async () => {
    state.language = 'de';
    state.config = { multiLanguage: true };
    const german = await locale('de-DE');
    const english = await locale('en-GB');
    const before = structuredClone([german, english]);
    const getTranslations = await load();
    const first = getTranslations();
    const second = getTranslations();

    state.localizationTexts = [
      { key: german.App.PageNotFound, value: 'REPLACED', localizationLanguageCode: 'de' }
    ];
    state.listeners.forEach((listener) => listener());

    expect(first.App.PageNotFound).toBe('REPLACED');
    expect(second.App.PageNotFound).toBe('REPLACED');
    expect([german, english]).toEqual(before);
  });

  it.each([
    ['de', undefined, 'Hallo'],
    ['fr', 'de', 'Hallo'],
    ['fr', undefined, 'Hello']
  ])('gives plugin texts for %s with default %s', async (code, defaultLanguage, greeting) => {
    state.language = code;
    state.config = { defaultLanguage: defaultLanguage as string | undefined };
    state.plugins.push({
      translations: {
        'en-GB': { Plugin: { Greeting: 'Hello', OnlyEnglish: 'Only' } },
        de: { Plugin: { Greeting: 'Hallo' } }
      }
    });
    const texts = (await load())();

    expect(texts.Plugin).toEqual({ Greeting: greeting, OnlyEnglish: 'Only' });
  });

  it.each(['en-GB', 'uk-UA', 'de-DE', 'fr-FR', 'nl-NL'])('starts with %s', async (file) => {
    const texts = await locale(file);
    state.language = file;

    expect(translated(texts, 'App', 'SwitchUser')).toBe(texts.App.SwitchUser);
    expect(translated((await load())(), 'App', 'SwitchUser')).toBe(texts.App.SwitchUser);
  });
});
