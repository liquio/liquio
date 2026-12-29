import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import moment from 'moment';
import React from 'react';
import { TranslatorProvider } from 'react-translate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
import en from 'core/translation/en-GB';
import Monitoring from './Monitoring';

const { onFilterChange } = vi.hoisted(() => ({ onFilterChange: vi.fn() }));

vi.mock('services/dataTable/useTable', async () => {
  const { useState } = await import('react');
  return {
    default: function useTable() {
      const [filters, setFilters] = useState<Record<string, unknown>>({});
      return {
        data: {},
        loading: false,
        filters,
        actions: {
          onFilterChange: (next: Record<string, unknown>) => {
            onFilterChange(next);
            setFilters(next);
          }
        }
      };
    }
  };
});

vi.mock('hooks/asModulePage', () => ({ default: (Page: React.ComponentType) => Page }));

vi.mock('layouts/LeftSidebar', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>
}));

const Page = Monitoring as unknown as React.ComponentType;

const { TimeFrom, TimeTo } = en.ElasticSettings;

const renderPage = () =>
  renderWithTheme(
    <TranslatorProvider translations={en}>
      <LocalizationProvider dateAdapter={AdapterDayjs}>
        <Page />
      </LocalizationProvider>
    </TranslatorProvider>
  );

const field = (label: string) => screen.getByRole('textbox', { name: label });

const openCalendar = (index: number) => {
  fireEvent.click(
    screen.getAllByRole('button', { name: /^(Choose a? ?date|Selected date)/ })[index]
  );
};

const day = (number: number) => screen.getByRole('gridcell', { name: String(number) });

describe('Monitoring dates', () => {
  beforeEach(() => {
    onFilterChange.mockClear();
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
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each([
    ['timeFrom', TimeFrom, 0],
    ['timeTo', TimeTo, 1]
  ])('shows, filters by and clears %s', async (name, label, index) => {
    renderPage();
    openCalendar(index);
    fireEvent.click(day(5));

    expect(field(label)).toHaveValue('2027-03-05');
    expect(onFilterChange).toHaveBeenLastCalledWith({ [name]: moment('2027-03-05').format() });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Clear selected date' }));
    expect(onFilterChange).toHaveBeenLastCalledWith({});
    expect(field(label)).not.toHaveValue('2027-03-05');
  });

  it.each([0, 1])('does not offer a day in the future in field %s', (index) => {
    renderPage();
    openCalendar(index);

    expect(day(15)).toBeEnabled();
    expect(day(16)).toBeDisabled();
  });
});
