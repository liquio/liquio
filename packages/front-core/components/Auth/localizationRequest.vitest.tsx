import React from 'react';
import { render, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { TranslatorProvider } from 'react-translate';
import { applyMiddleware, createStore } from 'redux';
import { thunk } from 'redux-thunk';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Auth from 'components/Auth';

const { getLocalizationTexts } = vi.hoisted(() => ({ getLocalizationTexts: vi.fn() }));

vi.mock('core/helpers/configLoader', () => ({
  getConfig: () => ({ multiLanguage: true, application: { type: 'manager' } })
}));
vi.mock('store', () => ({
  default: { getState: () => ({}), subscribe: () => {} },
  history: { replace: vi.fn() }
}));
vi.mock('application', () => ({ access: undefined, getInitActions: () => ({}) }));
vi.mock('actions/app', () => ({ ping: () => () => Promise.resolve({ message: 'pong' }) }));
vi.mock('actions/auth', async (importOriginal) => ({
  ...(await importOriginal<typeof import('actions/auth')>()),
  requestAuth: () => () => Promise.resolve({ userId: '1' }),
  requestUnits: () => () => Promise.resolve([])
}));
vi.mock('actions/localization', () => ({
  getLocalizationTexts,
  getLocalizationLanguages: () => () => Promise.resolve([])
}));
vi.mock('services/processList', () => ({
  default: { set: (_name: string, init: () => void) => init(), hasOrSet: () => {} }
}));
vi.mock('services/eds', () => ({ default: {} }));
vi.mock('components/Auth/LoginScreen', () => ({ default: () => null }));
vi.mock('components/Auth/BlockScreen', () => ({ default: () => null }));
vi.mock('components/Auth/ServiceMessage', () => ({ default: () => null }));
vi.mock('components/ChangePassword', () => ({ default: () => null }));
vi.mock('components/Snackbars/Message', () => ({ default: class {} }));

const renderAuth = () => {
  const store = createStore(() => ({ auth: {}, app: {}, errors: {} }), applyMiddleware(thunk));
  render(
    <Provider store={store}>
      <TranslatorProvider translations={{ locale: 'en' }}>
        <Auth />
      </TranslatorProvider>
    </Provider>
  );
};

beforeEach(() => {
  localStorage.clear();
  document.cookie = 'lang=; expires=Thu, 01 Jan 1970 00:00:01 GMT; path=/';
  getLocalizationTexts.mockReset().mockReturnValue(() => Promise.resolve());
});

describe('Auth localization texts', () => {
  it.each([
    [null, 'en'],
    ['ua', 'ua']
  ])('with stored language %s requests %s', async (stored, code) => {
    if (stored) localStorage.setItem('lang', stored);

    renderAuth();

    await waitFor(() => expect(getLocalizationTexts).toHaveBeenCalledWith(code));
    expect(localStorage.getItem('lang')).toBe(code);
  });
});
