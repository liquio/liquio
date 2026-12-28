import React from 'react';
import { fireEvent, screen } from '@testing-library/react';
import { AdapterMoment } from '@mui/x-date-pickers/AdapterMoment';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { TranslatorProvider } from 'react-translate';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
import enGB from 'translation/en-GB';
import ukUA from 'translation/uk-UA';
import RestoreRecordButton from './RestoreRecordButton';

vi.mock('helpers/configLoader', () => ({ getConfig: () => ({ application: {} }), loadConfig: vi.fn() }));
vi.mock('store', () => ({
  default: { getState: () => ({ auth: { info: {} } }), dispatch: vi.fn(), subscribe: vi.fn() },
  history: {}
}));
vi.mock('react-redux', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  connect: () => (component: unknown) => component
}));
vi.mock('actions/registry', () => ({
  checkRestoreRegisterStatus: vi.fn(),
  restoreRegistry: vi.fn()
}));
vi.mock('application/actions/registry', () => ({ requestRegisterKeyRecords: vi.fn() }));

// jsdom has no canvas; text inputs measure their value with it
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    measureText: () => ({ width: 0 })
  } as never);
});

describe('restore record dialog labels', () => {
  // `translate` keeps one translator per plural locale, and both files declare `en`
  it.each([
    ['English', enGB],
    ['Ukrainian', { ...ukUA, locale: 'fr' }]
  ])('are translated in %s', async (_language, texts) => {
    renderWithTheme(
      <TranslatorProvider translations={texts}>
        <LocalizationProvider dateAdapter={AdapterMoment}>
          <RestoreRecordButton selectedKey={{ id: 1, access: {}, lock: false }} actions={{}} />
        </LocalizationProvider>
      </TranslatorProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: texts.RegistryPage.RestoreRecord }));

    expect(await screen.findByLabelText(texts.RegistryPage.RestoreDate)).toBeInTheDocument();
    expect(screen.getByRole('dialog').textContent).toContain(texts.RegistryPage.RestoreTime);
    expect(screen.getByRole('dialog').textContent).not.toMatch(/DatePicker\.|RegistryPage\./);
  });
});
