import React from 'react';
import { TranslatorProvider } from 'react-translate';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Provider } from 'react-redux';
import { createStore } from 'redux';
import { createLanguage, getLanguages } from 'application/actions/multiLang';
import renderWithTheme from 'core/testHelpers/renderWithTheme';
import enGB from 'core/translation/en-GB';
import TranslationsPage from './index';

const { dispatch } = vi.hoisted(() => ({ dispatch: vi.fn(async (action: unknown) => action) }));

vi.mock('react-redux', async (importOriginal) => ({ ...(await importOriginal<object>()), useDispatch: () => dispatch }));
vi.mock('core/helpers/configLoader', () => ({ getConfig: () => ({ application: { environment: 'test' } }), loadConfig: async () => ({}) }));
vi.mock('services/dataTable/useTable', () => ({
  default: () => ({ data: [], loading: false, rowsSelected: [], actions: { load: vi.fn() } })
}));
vi.mock('application/actions/multiLang', () => ({
  getLanguages: vi.fn(() => []),
  createLanguage: vi.fn(),
  deleteLanguage: vi.fn(),
  createTranslation: vi.fn(),
  updateTranslation: vi.fn(),
  deleteTranslation: vi.fn(),
  searchLocalization: vi.fn(),
  exportLanguages: vi.fn(),
  exportTexts: vi.fn(),
  importLanguages: vi.fn(),
  importTexts: vi.fn()
}));
vi.mock('components/DataSheet', () => ({ default: () => null }));
vi.mock('hooks/asModulePage', () => ({ default: (Component: unknown) => Component }));
vi.mock('components/DataTable', () => ({
  default: ({ CustomToolbar }: { CustomToolbar: React.ComponentType }) => <CustomToolbar />
}));
vi.mock('layouts/LeftSidebar', () => ({
  default: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  Content: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
}));

const renderPage = () =>
  renderWithTheme(
    <TranslatorProvider translations={enGB}>
      <Provider store={createStore(() => ({ app: {}, auth: { info: {} } }))}>
        <TranslationsPage title="TranslationsPageTitle" />
      </Provider>
    </TranslatorProvider>
  );

const addLanguage = async (code: string) => {
  renderPage();
  fireEvent.click(screen.getByRole('button', { name: 'Edit Language Keys' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: code } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
  return dialog;
};

describe('new language code', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // jsdom has no canvas; the text field measures its value with one
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      measureText: () => ({ width: 0 })
    } as never);
  });

  it.each(['eng', 'en-GB', 'e', '1a'])('rejects %s without a request', async (code) => {
    const dialog = await addLanguage(code);

    expect(await within(dialog).findByText('Correct your input')).toBeInTheDocument();
    expect(createLanguage).not.toHaveBeenCalled();
  });

  it('saves an upper case code in lower case', async () => {
    await addLanguage('EN');

    await waitFor(() => expect(createLanguage).toHaveBeenCalledWith({ code: 'en', name: {}, isActive: true }));
  });
});

describe('new translation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      measureText: () => ({ width: 0 })
    } as never);
  });

  it('labels the field of each language with its code, also beside an element of that ID', async () => {
    vi.mocked(getLanguages).mockReturnValue([{ code: 'en' }, { code: 'uk' }] as never);
    const namesake = document.body.appendChild(document.createElement('div'));
    namesake.id = 'en';
    // A browser gives an element with an ID as a global of that name; jsdom doesn't
    vi.stubGlobal('en', namesake);

    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Add translation' }));
    const dialog = await screen.findByRole('dialog');

    expect(await within(dialog).findByRole('textbox', { name: 'en' })).toBeInTheDocument();
    expect(within(dialog).getByRole('textbox', { name: 'uk' })).toBeInTheDocument();
    expect(within(dialog).queryByText(/\[object/)).not.toBeInTheDocument();
    // The quotes that keep the code from being read as a name are never shown
    expect(dialog.innerHTML).not.toContain('&quot;en&quot;');
    namesake.remove();
    vi.unstubAllGlobals();
  });
});
