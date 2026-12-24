import React from 'react';
import { screen } from '@testing-library/react';
import moment from 'moment';
import 'moment/locale/uk';
import { Provider } from 'react-redux';
import { TranslatorProvider } from 'react-translate';
import { createStore } from 'redux';
import { afterEach, describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'testHelpers/renderWithTheme';
import enGB from 'translation/en-GB';
import ukUA from 'translation/uk-UA';
import SlotCalendar from './slotCalendar';

vi.mock('application/actions/registry', () => ({ requestRegisterKeyRecords: vi.fn() }));
vi.mock('components/JsonSchema', () => ({ ChangeEvent: class {} }));
vi.mock('services/processList', () => ({ default: { hasOrSet: () => new Promise(() => undefined) } }));
vi.mock('helpers/storage', () => ({ default: {} }));
vi.mock('components/JsonSchema/components/ElementContainer', () => ({
  default: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
}));
vi.mock('components/Scrollbar', () => ({
  default: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
}));

const previousLocale = moment.locale();

afterEach(() => {
  moment.locale(previousLocale);
});

const renderCalendar = (texts: unknown) =>
  renderWithTheme(
    <Provider store={createStore(() => ({}))}>
      <TranslatorProvider translations={texts as never}>
        <SlotCalendar onChange={() => undefined} rootDocument={{ data: {} }} />
      </TranslatorProvider>
    </Provider>
  );

describe('SlotCalendar active date', () => {
  it('has no Ukrainian year mark in English', () => {
    moment.locale('en');

    renderCalendar(enGB);

    expect(screen.getByText(`${moment().format('D MMMM YYYY')},`)).toBeInTheDocument();
  });

  it('keeps the year mark in Ukrainian', () => {
    moment.locale('uk');

    renderCalendar(ukUA);

    expect(screen.getByText(`${moment().format('D MMMM YYYY')} р.,`)).toBeInTheDocument();
  });
});
