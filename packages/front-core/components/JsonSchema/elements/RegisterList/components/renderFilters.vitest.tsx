import { existsSync } from 'node:fs';
import React from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import 'dayjs/locale/uk';
import { TranslatorProvider } from 'react-translate';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
import enGB from 'translation/en-GB';
import ukUA from 'translation/uk-UA';

vi.mock('components/JsonSchema/elements/StringElement', () => ({ default: () => null }));
vi.mock('helpers/renderOneLine', () => ({ default: ({ title }: { title: string }) => title }));

// `translate` keeps one translator per plural locale, and both files declare `en`
const uk = { ...ukUA, locale: 'fr' };

// The element's icons live in cabinet-front, so admin-front, which also runs this file, can't load it
const inCabinet = existsSync('src/application/modules/messages/pages/Message/assets/ic_calendar.svg');
const Filters = (
  inCabinet
    ? (await import('components/JsonSchema/elements/RegisterList/components/renderFilters')).default
    : null
) as unknown as React.ComponentType<Record<string, unknown>>;

beforeEach(() => {
  // A mouse, so that the pickers take their desktop form
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('pointer: fine'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  }));
});

const renderFilter = ({
  value,
  filter = {},
  texts = enGB as unknown,
  locale = 'en',
}: { value?: string; filter?: Record<string, unknown>; texts?: unknown; locale?: string } = {}) => {
  const onFilterChange = vi.fn();
  const props = {
    filters: {
      created: { type: 'string', variant: 'popup', control: 'date', description: 'Created', ...filter },
    },
    requestFilters: value ? { created: value } : {},
    onFilterChange,
    setCurrentPage: () => {},
    setSort: () => {},
    setSortDirection: () => {},
    rootDocument: { data: {} },
  };
  renderWithTheme(
    <TranslatorProvider translations={texts as never}>
      <LocalizationProvider dateAdapter={AdapterDayjs} adapterLocale={locale}>
        <Filters {...props} />
      </LocalizationProvider>
    </TranslatorProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Created' }));
  const input = document.querySelector('input') as HTMLInputElement;

  return { onFilterChange, input };
};

const openCalendar = (name: RegExp | string = /^(Choose a date|Selected date)/) => {
  fireEvent.click(screen.getByRole('button', { name }));
  return screen.getByRole('grid').closest('[role="dialog"]') as HTMLElement;
};

const day = (number: number) => screen.getByRole('gridcell', { name: String(number) });

describe.skipIf(!inCabinet)('date filters of the RegisterList element', () => {
  it('opens the calendar of an empty field with its button', () => {
    renderFilter();
    openCalendar();

    expect(screen.getByRole('grid')).toBeInTheDocument();
  });

  it('shows the value and opens the calendar on its month', () => {
    const { input } = renderFilter({ value: '10.03.2024' });

    expect(input).toHaveValue('10.03.2024');
    expect(within(openCalendar()).getByText('March 2024')).toBeInTheDocument();
  });

  it("stores a chosen day in the filter's format and closes the calendar", async () => {
    const { input, onFilterChange } = renderFilter({
      value: '2024/03/10',
      filter: { dateFormat: 'YYYY/MM/DD' },
    });
    openCalendar();
    fireEvent.click(day(15));

    expect(input).toHaveValue('2024/03/15');
    await waitFor(() => expect(screen.queryByRole('grid')).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(onFilterChange).toHaveBeenLastCalledWith({ created: '2024/03/15' });
  });

  it('keeps the limits of the filter', () => {
    renderFilter({
      value: '10.03.2024',
      filter: { minDate: '() => "05.03.2024"', maxDate: '() => "2024-03-20"' },
    });
    openCalendar();

    expect(day(4)).toBeDisabled();
    expect(day(5)).toBeEnabled();
    expect(day(20)).toBeEnabled();
    expect(day(21)).toBeDisabled();
  });

  it.each([
    ['English', enGB, 'en', 'March 2024'],
    ['Ukrainian', uk, 'uk', 'березень 2024'],
  ])('names the calendar and its buttons in %s', (_language, texts, locale, month) => {
    renderFilter({ value: '10.03.2024', texts, locale });
    const { LabelData, BtnPrevMonth, BtnNextMonth } = texts.DatePicker;

    const dialog = openCalendar(LabelData.replace('{{date}}', '10.03.2024'));

    expect(within(dialog).getByText(new RegExp(month, 'i'))).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: BtnPrevMonth })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: BtnNextMonth })).toBeInTheDocument();
  });
});
