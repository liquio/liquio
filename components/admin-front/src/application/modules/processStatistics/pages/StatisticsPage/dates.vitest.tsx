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
import StatisticsPage from './index';

const { requestById } = vi.hoisted(() => ({ requestById: vi.fn() }));

vi.mock('core/helpers/configLoader', () => ({ getConfig: () => ({ application: {} }) }));

vi.mock('application/actions/processStatistics', () => ({
  requestStatistics: () => ({
    type: 'REQUEST_STATISTICS',
    then: (resolve: (reports: unknown) => void) =>
      resolve([
        {
          reportId: 'by-day',
          name: 'By day',
          params: { day: { type: 'date', description: 'Day', example: '2027-01-01' } }
        }
      ])
  }),
  requestStatisticsById: (id: string, filters: Record<string, unknown>) => {
    requestById(id, filters);
    return { type: 'REQUEST_BY_ID', then: (resolve: (rows: unknown[]) => void) => resolve([]) };
  }
}));

vi.mock('hooks/asModulePage', () => ({ default: (Page: React.ComponentType) => Page }));

vi.mock('layouts/LeftSidebar', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>
}));

const Page = StatisticsPage as React.ComponentType<{ title: string }>;

const openReport = async () => {
  renderWithTheme(
    <Provider store={createStore((state = {}) => state)}>
      <TranslatorProvider translations={en}>
        <LocalizationProvider dateAdapter={AdapterDayjs}>
          <Page title="StatisticsPageTitle" />
        </LocalizationProvider>
      </TranslatorProvider>
    </Provider>
  );
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByRole('option', { name: /By day/ }));
};

const field = () => screen.getByRole('textbox', { name: 'Day' });

describe('StatisticsPage date parameter', () => {
  beforeEach(() => {
    localStorage.clear();
    requestById.mockClear();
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
    // jsdom has no canvas, which the report list uses to measure the chosen text
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      measureText: () => ({ width: 0 })
    } as never);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('shows a chosen day and sends it as YYYY-MM-DD', async () => {
    await openReport();
    fireEvent.click(screen.getByRole('button', { name: /^(Choose a? ?date|Selected date)/ }));
    fireEvent.click(screen.getByRole('gridcell', { name: '5' }));

    expect(field()).toHaveValue('2027-03-05');
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(requestById).toHaveBeenCalledWith('by-day', { day: '2027-03-05' }));
  });

  it('empties the field when cleared', async () => {
    await openReport();
    fireEvent.click(screen.getByRole('button', { name: /^Choose a date/ }));
    fireEvent.click(screen.getByRole('gridcell', { name: '5' }));
    fireEvent.click(screen.getByRole('button', { name: 'Clear selected date' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    expect(await screen.findByText(en.StatisticsPage.RequiredField)).toBeInTheDocument();
    expect(requestById).not.toHaveBeenCalled();
  });

  it('marks an empty required date at the field', async () => {
    await openReport();
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    expect(field()).toHaveAccessibleDescription(en.StatisticsPage.RequiredField);
    expect(field()).toHaveAttribute('aria-invalid', 'true');
    expect(requestById).not.toHaveBeenCalled();
  });
});
