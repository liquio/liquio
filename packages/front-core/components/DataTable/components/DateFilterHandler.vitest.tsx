import React from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import 'dayjs/locale/uk';
import { TranslatorProvider } from 'react-translate';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import DateFilterHandler from 'components/DataTable/components/DateFilterHandler';
import renderWithTheme from 'core/testHelpers/renderWithTheme';
import enGB from 'translation/en-GB';
import ukUA from 'translation/uk-UA';

// `translate` keeps one translator per plural locale, and both files declare `en`
const uk = { ...ukUA, locale: 'fr' };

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

const Controlled = ({ onChange, value: initial = '' }: { onChange: (value: unknown) => void; value?: string }) => {
  const [value, setValue] = React.useState(initial);

  return (
    <DateFilterHandler
      name="Created"
      type="handler"
      value={value}
      onChange={(newValue: string) => {
        onChange(newValue);
        setValue(newValue);
      }}
    />
  );
};

const renderFilter = (value?: string, texts: unknown = enGB, locale = 'en') => {
  const onChange = vi.fn();
  const view = renderWithTheme(
    <TranslatorProvider translations={texts as never}>
      <LocalizationProvider dateAdapter={AdapterDayjs} adapterLocale={locale}>
        <Controlled onChange={onChange} value={value} />
      </LocalizationProvider>
    </TranslatorProvider>,
  );

  return { ...view, onChange, input: view.container.querySelector('input') as HTMLInputElement };
};

const openCalendar = () => {
  fireEvent.click(screen.getByRole('button', { name: /^(Choose a date|Selected date)/ }));
  return screen.getByRole('dialog');
};

const day = (number: number) => screen.getByRole('gridcell', { name: String(number) });

describe('DateFilterHandler', () => {
  it('opens the calendar of an empty field with its button', () => {
    renderFilter();
    openCalendar();

    expect(screen.getByRole('grid')).toBeInTheDocument();
  });

  it('shows the value and opens the calendar on its month', () => {
    const { input } = renderFilter('2024-03-10');

    expect(input).toHaveValue('2024-03-10');
    expect(within(openCalendar()).getByText('March 2024')).toBeInTheDocument();
  });

  it('passes a chosen day on as YYYY-MM-DD and closes the calendar', async () => {
    const { input, onChange } = renderFilter('2024-03-10');
    openCalendar();
    fireEvent.click(day(15));

    expect(onChange).toHaveBeenLastCalledWith('2024-03-15');
    expect(input).toHaveValue('2024-03-15');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('passes a typed date on', () => {
    const { input, onChange } = renderFilter();
    fireEvent.change(input, { target: { value: '2024-03-15' } });

    expect(onChange).toHaveBeenLastCalledWith('2024-03-15');
  });

  it('does not offer days in the future', () => {
    // A fixed day, so that the month always has days after it
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2024, 2, 10, 12));
    renderFilter('2024-03-01');
    openCalendar();

    expect(day(10)).toBeEnabled();
    expect(day(11)).toBeDisabled();
    vi.useRealTimers();
  });

  it.each([
    ['English', enGB, 'en', 'March 2024'],
    ['Ukrainian', uk, 'uk', 'березень 2024'],
  ])('names the calendar and its buttons in %s', (_language, texts, locale, month) => {
    renderFilter('2024-03-10', texts, locale);
    const { LabelData, BtnPrevMonth, BtnNextMonth } = texts.DatePicker;

    fireEvent.click(screen.getByRole('button', { name: LabelData.replace('{{date}}', '2024-03-10') }));
    const dialog = screen.getByRole('dialog');

    expect(within(dialog).getByText(new RegExp(month, 'i'))).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: BtnPrevMonth })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: BtnNextMonth })).toBeInTheDocument();
  });
});
