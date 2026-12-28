import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import dayjs from 'dayjs';
import { translate } from 'react-translate';
import type { Translate } from 'react-translate';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import { legacy_createStore as createStore } from 'redux';

import reducers from 'reducers';
import App from './App';
import de from 'variables/translations/de-DE';
import en from 'variables/translations/en-GB';
import fr from 'variables/translations/fr-FR';
import nl from 'variables/translations/nl-NL';
import uk from 'variables/translations/uk-UA';
import { deleteCookieForTests } from './testHelpers/cookies';

const mockedConfig = vi.hoisted(() => vi.fn());
vi.mock('helpers/configLoader', () => ({ getConfig: mockedConfig }));
vi.mock('store', () => ({ default: createStore(reducers) }));
vi.mock('components/Auth', () => ({ default: ({ children }: { children?: React.ReactNode }) => <div data-testid="auth">{children}</div> }));
// The routes are swapped per test. A `Redirect` entry has no `from`, so inside a `Switch` it matches every
// location that no earlier route matched.
const routes = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock('routes', () => ({ default: routes }));
const normalRoutes = () => [
  { path: '/one', component: () => <p>page one</p> },
  { path: '/exact', component: () => <p>exact page</p> },
  { path: '*', component: () => <p>not found</p> },
];

// The language is chosen when the translations are first imported, so tests that depend on it load a fresh App.
const loadApp = async () => {
  vi.resetModules();
  return (await import('./App')).default;
};

describe('App', () => {
  beforeEach(() => {
    routes.splice(0, routes.length, ...normalRoutes());
    mockedConfig.mockReset().mockReturnValue({ application: {}, APP_NAME: 'liquio', APP_TITLE: 'Liquio', defaultLanguage: 'en' });
    window.history.pushState({}, '', '/one');
    document.title = '';
  });

  afterEach(() => {
    deleteCookieForTests('lang');
  });

  it('renders the matching route inside Auth', () => {
    const { getByText, getByTestId } = render(<App />);
    expect(getByTestId('auth')).toContainElement(getByText('page one'));
  });

  it('falls back to the catch-all route', () => {
    window.history.pushState({}, '', '/nowhere');
    const { getByText } = render(<App />);
    expect(getByText('not found')).toBeInTheDocument();
  });

  it('matches routes with `exact` (a longer path does not match a shorter route)', () => {
    window.history.pushState({}, '', '/exact/more');
    const { getByText } = render(<App />);
    expect(getByText('not found')).toBeInTheDocument();
  });

  it('follows a redirect entry by changing the location (none of the real routes has one)', () => {
    routes.splice(0, routes.length, { path: '/old', redirect: true, to: '/one' }, ...normalRoutes());
    window.history.pushState({}, '', '/old');
    render(<App />);
    expect(window.location.pathname).toBe('/one');
  });

  it('sets the document title from the config', async () => {
    render(<App />);
    await waitFor(() => expect(document.title).toBe('Liquio'));
  });

  it.each([
    ['uk', 'uk'],
    [undefined, 'en'],
  ])('drops the cookie "eng" and uses the title from the config (defaultLanguage %s)', async (defaultLanguage, language) => {
    mockedConfig.mockReturnValue({ application: {}, APP_TITLE: 'Liquio', defaultLanguage });
    document.cookie = 'lang=eng';
    const FreshApp = await loadApp();
    render(<FreshApp />);
    await waitFor(() => expect(document.title).toBe('Liquio'));
    expect(document.cookie).not.toContain('lang=');
    expect(document.documentElement.lang).toBe(language);
  });

  it('sets the title to "undefined" when the config has no APP_TITLE (kept)', async () => {
    mockedConfig.mockReturnValue({ application: {} });
    render(<App />);
    await waitFor(() => expect(document.title).toBe('undefined'));
  });

  it.each([
    ['en', 'en', en],
    ['uk', 'uk', uk],
    ['ua', 'uk', uk],
    ['fr', 'fr', fr],
    ['de', 'de', de],
    ['de-DE', 'de', de],
    ['nl', 'nl', nl],
    ['nl-NL', 'nl', nl],
  ])('renders translated texts for "%s"', async (defaultLanguage, language, texts) => {
    mockedConfig.mockReturnValue({ application: {}, APP_TITLE: 'Liquio', defaultLanguage });
    const Page = translate('App')(({ t }: { t: Translate }) => <p>{t('PageNotFound')}</p>);
    routes.splice(0, routes.length, { path: '/one', component: Page });
    const FreshApp = await loadApp();
    const { getByText } = render(<FreshApp />);
    expect(getByText(texts.App.PageNotFound)).toBeInTheDocument();
    expect(document.documentElement.lang).toBe(language);
  });

  describe('locale', () => {
    const renderCalendar = async (config: Record<string, unknown>) => {
      routes.splice(
        0,
        routes.length,
        {
          path: '/one',
          component: () => <DatePicker open value={dayjs('2020-03-04')} onChange={() => {}} slotProps={{ textField: { slotProps: { htmlInput: { role: 'button' } } } }} />,
        },
        ...normalRoutes(),
      );
      mockedConfig.mockReturnValue({ application: {}, APP_NAME: 'liquio', APP_TITLE: 'Liquio', ...config });
      const FreshApp = await loadApp();
      const result = render(<FreshApp />);
      await waitFor(() => expect(result.container.ownerDocument.body.textContent).toMatch(/2020/));
      return result.container.ownerDocument.body.textContent || '';
    };

    it('renders English month for "en"', async () => {
      expect(await renderCalendar({ defaultLanguage: 'en' })).toContain('March 2020');
    });

    it('falls back to English when defaultLanguage is missing', async () => {
      expect(await renderCalendar({ defaultLanguage: undefined })).toContain('March 2020');
    });

    it('renders the Ukrainian month for "uk"', async () => {
      const text = await renderCalendar({ defaultLanguage: 'uk' });
      expect(text).toMatch(/березень 2020/i);
    });

    it('renders the French month for "fr"', async () => {
      expect(await renderCalendar({ defaultLanguage: 'fr' })).toMatch(/mars 2020/i);
    });

    it.each([
      ['de', /März 2020/],
      ['de-DE', /März 2020/],
      ['nl', /maart 2020/],
      ['nl-NL', /maart 2020/],
    ])('renders the month in the language of "%s"', async (defaultLanguage, month) => {
      expect(await renderCalendar({ defaultLanguage })).toMatch(month);
    });

    it('follows the language cookie over the configured default', async () => {
      document.cookie = 'lang=uk';
      expect(await renderCalendar({ defaultLanguage: 'en' })).toMatch(/березень 2020/i);
    });

    it('renders English for a language without texts', async () => {
      expect(await renderCalendar({ defaultLanguage: 'es' })).toContain('March 2020');
    });
  });
});
