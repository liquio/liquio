import React from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { TranslatorProvider } from 'react-translate';
import { createStore } from 'redux';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
import enGB from 'translation/en-GB';
import ukUA from 'translation/uk-UA';
import AddUnitUser from './AddUnitUser';

vi.mock('helpers/configLoader', () => ({ getConfig: () => ({ application: {} }), loadConfig: vi.fn() }));
vi.mock('store', () => ({
  default: { getState: () => ({ auth: { info: {} } }), dispatch: vi.fn(), subscribe: vi.fn() },
  history: {}
}));

// `translate` keeps one translator per plural locale, and both files declare `en`
const english = enGB;
const ukrainian = { ...ukUA, locale: 'fr' };
const cyrillic = /[\u0400-\u04ff]/;

// jsdom has no canvas; text inputs measure their value with it
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    measureText: () => ({ width: 0 })
  } as never);
});

const openForm = async (texts: typeof enGB | typeof ukrainian) => {
  const handleAddUnitUser = vi.fn().mockResolvedValue({});
  renderWithTheme(
    <Provider store={createStore(() => ({ auth: { info: {}, userUnits: [] } }))}>
      <TranslatorProvider translations={texts}>
        <AddUnitUser actions={{ handleAddUnitUser, load: vi.fn() }} />
      </TranslatorProvider>
    </Provider>
  );
  fireEvent.click(screen.getByRole('button', { name: texts.UserListPage.AddUnitUser }));
  // The fields are loaded lazily
  await waitFor(() => expect(screen.getAllByRole('textbox')).toHaveLength(4), { timeout: 10000 });
  return { handleAddUnitUser };
};

// The fields are queried one by one: a change can replace the inputs
const fill = (values: string[]) =>
  values.forEach((value, index) => {
    fireEvent.change(screen.getAllByRole('textbox')[index], { target: { value } });
  });

const save = () =>
  fireEvent.click(
    screen
      .getAllByRole('button')
      .filter((button) => button.closest('.MuiDialogActions-root'))[1]
  );

const dialogText = () => screen.getByRole('dialog').textContent as string;

describe('add unit user form', () => {
  it('has no Ukrainian labels or errors in English', async () => {
    await openForm(english);
    fill(['1', 'Smith', '-', 'John']);
    save();

    const { AddUserIpn, LastName, FirstName, MiddleName } = english.UserListPage;
    await waitFor(() =>
      expect(dialogText()).toContain(english.UserListPage.AddUserInvalidValue)
    );
    for (const text of [AddUserIpn, LastName, FirstName, MiddleName]) {
      expect(dialogText()).toContain(text);
    }
    expect(dialogText()).toContain(english.UserListPage.AddUserOnlyCyrillic);
    expect(dialogText()).toContain(english.UserListPage.AddUserNeedsLetters);
    expect(dialogText()).not.toMatch(cyrillic);
  });

  it('keeps the Ukrainian texts', async () => {
    await openForm(ukrainian);
    fill(['1', 'Smith', '-', '']);
    save();

    await waitFor(() => expect(dialogText()).toContain('Некоректне значення'));
    for (const text of [
      'РНОКПП або серія та номер паспорта або номер ID-картки',
      'Прізвище',
      'Ім\'я',
      'По батькові',
      'Не може містити латинські букви та символи, окрім дефісу та пробілу',
      'Має містити букви'
    ]) {
      expect(dialogText()).toContain(text);
    }
  });

  it('rejects a name in Latin letters', async () => {
    const { handleAddUnitUser } = await openForm(english);
    fill(['12345678', 'Smith', 'Іван']);
    save();

    await waitFor(() =>
      expect(dialogText()).toContain(english.UserListPage.AddUserOnlyCyrillic)
    );
    expect(handleAddUnitUser).not.toHaveBeenCalled();
  });

  it('accepts a valid Ukrainian name', async () => {
    const { handleAddUnitUser } = await openForm(english);
    fill(['12345678', 'Шевченко', 'Тарас']);
    save();

    await waitFor(() =>
      expect(handleAddUnitUser).toHaveBeenCalledWith({
        ipn: '12345678',
        lastName: 'Шевченко',
        firstName: 'Тарас'
      })
    );
  });
});
