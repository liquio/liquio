import React from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import 'dayjs/locale/uk';
import moment from 'moment';
import { TranslatorProvider } from 'react-translate';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import KeyboardDatePicker from 'components/KeyboardDatePicker';
import renderWithTheme from 'core/testHelpers/renderWithTheme';
import enGB from 'translation/en-GB';
import ukUA from 'translation/uk-UA';

// `translate` keeps one translator per plural locale, and both files declare `en`
const uk = { ...ukUA, locale: 'fr' };

const stubPointer = (pointer: 'fine' | 'coarse') =>
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes(`pointer: ${pointer}`),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  }));

beforeEach(() => stubPointer('fine'));

const Controlled = ({
  onChange,
  value: initial = null,
  ...props
}: Record<string, unknown> & { onChange: (event: unknown) => void; value?: unknown }) => {
  const [value, setValue] = React.useState(initial);

  return (
    <KeyboardDatePicker
      label="DueDate"
      {...props}
      value={value}
      onChange={(event: { value: string }) => {
        onChange(event);
        setValue(event.value);
      }}
    />
  );
};

const renderPicker = (props: Record<string, unknown> = {}, texts: unknown = enGB, locale = 'en') => {
  const onChange = vi.fn();
  const view = renderWithTheme(
    <TranslatorProvider translations={texts as never}>
      <LocalizationProvider dateAdapter={AdapterDayjs} adapterLocale={locale}>
        <Controlled onChange={onChange} {...props} />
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

describe('KeyboardDatePicker', () => {
  it('opens the calendar of an empty field with its button', () => {
    renderPicker();
    openCalendar();

    expect(screen.getByRole('grid')).toBeInTheDocument();
  });

  it.each([
    ['a moment', moment('2024-03-10')],
    ['a text', '10 March 2024'],
  ])('shows %s as value and opens the calendar on its month', (_case, value) => {
    const { input } = renderPicker({ value });

    expect(input).toHaveValue('10 March 2024');
    expect(within(openCalendar()).getByText('March 2024')).toBeInTheDocument();
  });

  it('passes a chosen day on in `dateFormat` and closes the calendar', async () => {
    const { input, onChange } = renderPicker({
      value: moment('2024-03-10T12:30:00'),
      dateFormat: 'DD.MM.YYYY HH:mm',
    });
    openCalendar();
    fireEvent.click(day(15));

    expect(onChange).toHaveBeenLastCalledWith({ name: 'default', value: '15.03.2024 12:30' });
    expect(input).toHaveValue('15.03.2024 12:30');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('passes an empty value on when cleared', () => {
    const { input, onChange } = renderPicker({ value: '10 March 2024', name: 'due' });
    fireEvent.click(screen.getByRole('button', { name: 'Clear selected date' }));

    expect(onChange).toHaveBeenLastCalledWith({ name: 'due', value: '' });
    expect(input).toHaveValue('DD MMMM YYYY');
  });

  it('does not offer days before `minDate`', () => {
    renderPicker({ value: '10 March 2024', minDate: '05 March 2024' });
    openCalendar();

    expect(day(4)).toBeDisabled();
    expect(day(5)).toBeEnabled();
  });

  it('passes a chosen day on in the form for touch screens', () => {
    stubPointer('coarse');
    const { input, onChange } = renderPicker({ value: '10 March 2024' });
    fireEvent.click(input);
    fireEvent.click(day(15));

    expect(onChange).toHaveBeenLastCalledWith({ name: 'default', value: '15 March 2024' });
  });

  it.each([
    ['English', enGB, 'en', 'March 2024'],
    ['Ukrainian', uk, 'uk', 'березень 2024'],
  ])('names the calendar and its buttons in %s', (_language, texts, locale, month) => {
    renderPicker({ value: moment('2024-03-10'), dateFormat: 'DD.MM.YYYY' }, texts, locale);
    const { LabelData, BtnPrevMonth, BtnNextMonth } = texts.DatePicker;

    fireEvent.click(screen.getByRole('button', { name: LabelData.replace('{{date}}', '10.03.2024') }));
    const dialog = screen.getByRole('dialog');

    expect(within(dialog).getByText(new RegExp(month, 'i'))).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: BtnPrevMonth })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: BtnNextMonth })).toBeInTheDocument();
  });
});
