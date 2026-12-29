import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { TranslatorProvider } from 'react-translate';
import { createStore } from 'redux';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
import en from 'core/translation/en-GB';
import ProcessesMetrics from './index';

const { requestMetrics } = vi.hoisted(() => ({ requestMetrics: vi.fn() }));

vi.mock('core/helpers/configLoader', () => ({ getConfig: () => ({ application: {} }) }));

vi.mock('application/actions/metrics', () => ({
  requestProcessesMetrics: (filters: Record<string, unknown>) => {
    requestMetrics(filters);
    return { type: 'REQUEST_METRICS', then: (resolve: (rows: unknown[]) => void) => resolve([]) };
  }
}));

vi.mock('hooks/asModulePage', () => ({ default: (Page: React.ComponentType) => Page }));

vi.mock('layouts/LeftSidebar', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>
}));

const Page = ProcessesMetrics as unknown as React.ComponentType<{ title: string }>;

const { dateFrom, dateTo } = en.MetricsPage;

const renderPage = () =>
  renderWithTheme(
    <Provider store={createStore((state = {}) => state)}>
      <TranslatorProvider translations={en}>
        <LocalizationProvider dateAdapter={AdapterDayjs}>
          <Page title="MetricsPageTitle" />
        </LocalizationProvider>
      </TranslatorProvider>
    </Provider>
  );

const field = (label: string) => screen.getByRole('textbox', { name: label });

// Both fields have a button of the same name: the first one is "from", the second "to"
const openCalendar = (index: number) => {
  fireEvent.click(
    screen.getAllByRole('button', { name: /^(Choose a? ?date|Selected date)/ })[index]
  );
};

const day = (number: number) => screen.getByRole('gridcell', { name: String(number) });

const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

describe('ProcessesMetrics dates', () => {
  beforeEach(() => {
    requestMetrics.mockClear();
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2027, 2, 15, 12) });
    // A mouse, so that the picker takes its desktop form
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('pointer: fine'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {}
    }));
    // jsdom has no canvas; the search field measures its value with one
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      measureText: () => ({ width: 0 })
    } as never);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each([
    ['dateFrom', dateFrom, 0],
    ['dateTo', dateTo, 1]
  ])('shows, requests and clears %s', async (name, label, index) => {
    renderPage();
    openCalendar(index);
    fireEvent.click(day(5));

    expect(field(label)).toHaveValue('2027-03-05');
    await waitFor(() => expect(requestMetrics).toHaveBeenLastCalledWith({ [name]: '2027-03-05' }));
    await closed();

    fireEvent.click(screen.getByRole('button', { name: 'Clear selected date' }));
    await waitFor(() => expect(requestMetrics).toHaveBeenLastCalledWith({}));
    expect(field(label)).not.toHaveValue('2027-03-05');
  });

  it.each([0, 1])('does not offer a day in the future in field %s', (index) => {
    renderPage();
    openCalendar(index);

    expect(day(15)).toBeEnabled();
    expect(day(16)).toBeDisabled();
  });

  it('does not offer an end before the start', async () => {
    renderPage();
    openCalendar(0);
    fireEvent.click(day(10));
    await closed();
    openCalendar(1);

    expect(day(9)).toBeDisabled();
    expect(day(10)).toBeEnabled();
  });
});
