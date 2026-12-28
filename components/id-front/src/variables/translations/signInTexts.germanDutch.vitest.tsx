import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';
import type { RenderResult } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { legacy_createStore as createStore } from 'redux';

import renderWithTranslations from '../../testHelpers/renderWithTranslations';
import reducers from 'reducers';
import de from './de-DE';
import en from './en-GB';
import nl from './nl-NL';

// Renders the login and two-factor pages with the real German and Dutch files.
vi.mock('actions/auth', () => ({
  checkSMSCode: vi.fn(),
  checkTotpCode: vi.fn(),
  handleLoginByPassword: vi.fn(),
  handleLoginByLdap: vi.fn(),
  handleChangePassword: vi.fn(),
  handlePKCS7Auth: vi.fn(),
}));
vi.mock('actions/eds', () => ({ requestSignData: vi.fn() }));
vi.mock('helpers/configLoader', () => ({ getConfig: () => ({ application: {}, BACKEND_URL: '#api' }) }));
vi.mock('helpers/authProvidersLoader', () => ({
  getAuthProviders: () => [
    { type: 'local', id: 'local' },
    { type: 'x509', id: 'x509' },
    { type: 'ldap', id: 'ldap' },
  ],
}));

// `translate()` keeps the first texts a component sees for a locale, so each language loads the pages anew.
const loadPages = async () => {
  vi.resetModules();
  return {
    LoginPage: (await import('pages/Login')).default,
    TwoFactorAuthPage: (await import('pages/TwoFactorAuth')).default,
  };
};

const render = (element: React.ReactElement, texts: unknown) =>
  renderWithTranslations(
    <Provider store={createStore(reducers)}>
      <MemoryRouter>{element}</MemoryRouter>
    </Provider>,
    texts,
  );

// Parts of more than one word of the English values. A value is split at its placeholders, which the page fills in.
const englishSentences = (node: object): string[] =>
  Object.values(node).flatMap((value) => {
    if (typeof value === 'object') return englishSentences(value);
    return String(value)
      .split(/\{\{\w+\}\}/)
      .map((part) => part.trim())
      .filter((part) => /\S\s+\S/.test(part));
  });

const expectTranslated = ({ baseElement }: RenderResult) => {
  const attributes = Array.from(baseElement.querySelectorAll('[aria-label], [title], [placeholder]'), (node) =>
    ['aria-label', 'title', 'placeholder'].map((name) => node.getAttribute(name) ?? '').join('\n'),
  );
  const shown = [baseElement.textContent, ...attributes].join('\n');
  expect(shown).not.toMatch(/\b(App|Layout|LoginPage|SignForm|DatePicker|TwoFactorAuthPage|Footer|Navigator|Elements)\./);
  expect(englishSentences(en).filter((sentence) => shown.includes(sentence))).toEqual([]);
};

describe.each([
  ['German', de],
  ['Dutch', nl],
])('%s sign-in pages', (_name, texts) => {
  afterEach(() => {
    localStorage.removeItem('isMobileAuth');
  });

  it('login page: the method list and the mobile error', async () => {
    const { LoginPage } = await loadPages();
    localStorage.setItem('isMobileAuth', 'true');
    const result = render(<LoginPage />, texts);
    expect(await result.findByText(texts.LoginPage.MobileAuthErrorText)).toBeInTheDocument();
    expect(result.getByText(texts.LoginPage.infoTitle)).toBeInTheDocument();
    expectTranslated(result);
  });

  it.each([
    ['password', texts.LoginPage.LoginAndPass, texts.LoginPage.LoginAndPass],
    ['directory account', texts.LoginPage.LoginLdap, texts.LoginPage.LoginLdap],
    ['personal key', texts.LoginPage.keySign, texts.LoginPage.TITLE],
  ])('login page: the %s form', async (_form, button, heading) => {
    const { LoginPage } = await loadPages();
    const result = render(<LoginPage />, texts);
    fireEvent.click(result.getByRole('button', { name: button }));
    expect(result.getByRole('heading', { name: heading })).toBeInTheDocument();
    expectTranslated(result);
  });

  it('two-factor page by SMS, with both errors', async () => {
    const { TwoFactorAuthPage } = await loadPages();
    const { checkSMSCode } = await import('actions/auth');
    vi.mocked(checkSMSCode).mockResolvedValue({ success: false });
    const result = render(<TwoFactorAuthPage values={{ phone: '+000' }} />, texts);
    const confirm = () => fireEvent.click(result.getByRole('button', { name: texts.TwoFactorAuthPage.ACTIVATE }));

    confirm();
    expect(await result.findByText(texts.TwoFactorAuthPage.EMPTY_CODE_ERROR)).toBeInTheDocument();
    expectTranslated(result);

    fireEvent.change(result.getByLabelText(texts.TwoFactorAuthPage.ACTIVATION_CODE), { target: { value: '1' } });
    confirm();
    expect(await result.findByText(texts.TwoFactorAuthPage.ACTIVATION_CODE_INVALID)).toBeInTheDocument();
    expectTranslated(result);
  });

  it('two-factor page by app', async () => {
    const { TwoFactorAuthPage } = await loadPages();
    const result = render(<TwoFactorAuthPage values={{ twoFactorType: 'totp' }} />, texts);
    expect(result.getByText(texts.TwoFactorAuthPage.TITLETFA)).toBeInTheDocument();
    expectTranslated(result);
  });
});
