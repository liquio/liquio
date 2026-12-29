import React from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import 'dayjs/locale/uk';
import { TranslatorProvider } from 'react-translate';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import CustomDatePicker from 'components/CustomInput/CustomDatePicker';
import DateElement from 'components/JsonSchema/elements/Date';
import renderWithTheme from 'core/testHelpers/renderWithTheme';
import enGB from 'translation/en-GB';
import ukUA from 'translation/uk-UA';

vi.mock('helpers/configLoader', () => ({ getConfig: () => ({ application: {} }), loadConfig: vi.fn() }));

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

const renderInApp = (ui: React.ReactElement, texts: unknown = enGB, locale = 'en') =>
  renderWithTheme(
    <TranslatorProvider translations={texts as never}>
      <LocalizationProvider dateAdapter={AdapterDayjs} adapterLocale={locale}>
        {ui}
      </LocalizationProvider>
    </TranslatorProvider>,
  );

const Controlled = ({
  onChange,
  date: initial = '',
  ...props
}: Record<string, unknown> & { onChange?: (value: string) => void; date?: string }) => {
  const [date, setDate] = React.useState(initial);

  return (
    <CustomDatePicker
      label="Birthday"
      incomingFormat="YYYY-MM-DD"
      {...props}
      date={date}
      onChange={(value: string) => {
        onChange?.(value);
        setDate(value);
      }}
    />
  );
};

const renderPicker = (props: Record<string, unknown> = {}, texts?: unknown, locale?: string) => {
  const onChange = vi.fn();
  const view = renderInApp(<Controlled onChange={onChange} {...props} />, texts, locale);
  const input = view.container.querySelector('input') as HTMLInputElement;
  const type = (text: string) => fireEvent.change(input, { target: { value: text } });

  return { ...view, onChange, input, type };
};

/** Types as a user does: into the selected part of the field, one key at a time. */
const typeKeys = async (input: HTMLInputElement, keys: string) => {
  act(() => input.focus());
  await waitFor(() => expect(input.selectionEnd).toBeGreaterThan(0));

  for (const key of keys) {
    const { value, selectionStart, selectionEnd } = input;
    fireEvent.change(input, {
      target: { value: value.slice(0, selectionStart!) + key + value.slice(selectionEnd!) },
    });
  }
};

const openCalendar = (name: RegExp | string = /^(Choose a date|Selected date)/) => {
  fireEvent.click(screen.getByRole('button', { name }));
  return screen.getByRole('dialog');
};

const day = (number: number) => screen.getByRole('gridcell', { name: String(number) });

describe('CustomDatePicker', () => {
  it('opens the calendar of an empty field with its button', () => {
    renderPicker();

    expect(openCalendar('Choose a date')).toBeInTheDocument();
    expect(screen.getByRole('grid')).toBeInTheDocument();
  });

  it('shows the value and opens the calendar on its month', () => {
    const { input } = renderPicker({ date: '2024-03-10' });

    expect(input).toHaveValue('10.03.2024');
    const dialog = openCalendar('Selected date 10.03.2024');
    expect(within(dialog).getByText('March 2024')).toBeInTheDocument();
  });

  it('passes a chosen day on in `incomingFormat` and closes the calendar', async () => {
    const { input, onChange } = renderPicker({ date: '2024-03-10' });
    openCalendar();
    fireEvent.click(day(15));

    expect(onChange).toHaveBeenLastCalledWith('2024-03-15');
    expect(input).toHaveValue('15.03.2024');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('passes an empty text on when cleared', () => {
    const { input, onChange } = renderPicker({ date: '2024-03-10' });
    fireEvent.click(screen.getByRole('button', { name: 'Clear selected date' }));

    expect(onChange).toHaveBeenLastCalledWith('');
    expect(input).toHaveValue('DD.MM.YYYY');
  });

  it('passes a valid typed date on', () => {
    const { onChange, type } = renderPicker();
    type('15.03.2024');

    expect(onChange).toHaveBeenLastCalledWith('2024-03-15');
  });

  it.each([
    ['too early', '01.01.2024', 'Date must not be earlier than 05.03.2024'],
    ['too late', '01.05.2024', 'Date must be no later than 20.03.2024'],
  ])('reports a typed date that is %s', (_case, text, message) => {
    const { onChange, type } = renderPicker({ minDate: '2024-03-05', maxDate: '2024-03-20' });
    type(text);

    expect(screen.getByText(message)).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('reports a typed date that is invalid', async () => {
    const { input, onChange } = renderPicker();
    await typeKeys(input, '31022024');

    expect(input).toHaveValue('31.02.2024');
    expect(screen.getByText('Enter a date in the format 01.01.2000')).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('passes a date typed key by key on only when it is complete', async () => {
    const { input, onChange } = renderPicker();
    await typeKeys(input, '15032024');

    expect(onChange.mock.calls).toEqual([['2024-03-15']]);
  });

  it('reports a date from the parent that is out of the limits', () => {
    renderPicker({ date: '2024-01-01', minDate: '2024-03-05' });

    expect(screen.getByText('Date must not be earlier than 05.03.2024')).toBeInTheDocument();
  });

  it('shows the error of the parent for an empty field', () => {
    renderPicker({ error: 'Required field' });

    expect(screen.getByText('Required field')).toBeInTheDocument();
  });

  it('does not offer days outside the limits', () => {
    renderPicker({ date: '2024-03-10', minDate: '2024-03-05', maxDate: '2024-03-20' });
    openCalendar();

    expect(day(4)).toBeDisabled();
    expect(day(5)).toBeEnabled();
    expect(day(20)).toBeEnabled();
    expect(day(21)).toBeDisabled();
  });

  it('offers only the allowed days', () => {
    renderPicker({ date: '2024-03-10', allowedDays: ['10.03.2024', '12.03.2024'] });
    openCalendar();

    expect(day(12)).toBeEnabled();
    expect(day(11)).toBeDisabled();
  });

  it('does not offer the disabled days', () => {
    renderPicker({ date: '2024-03-10', disabledDays: ['12.03.2024'] });
    openCalendar();

    expect(day(11)).toBeEnabled();
    expect(day(12)).toBeDisabled();
  });

  it.each([
    ['English', enGB, 'en', 'March 2024'],
    ['Ukrainian', uk, 'uk', 'березень 2024'],
  ])('names the calendar and its buttons in %s', (_language, texts, locale, month) => {
    renderPicker({ date: '2024-03-10' }, texts, locale);
    const { LabelData, BtnPrevMonth, BtnNextMonth, ClearInputBtn } = texts.DatePicker;

    expect(screen.getByRole('button', { name: ClearInputBtn })).toBeInTheDocument();
    const dialog = openCalendar(LabelData.replace('{{date}}', '10.03.2024'));
    expect(within(dialog).getByText(new RegExp(month, 'i'))).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: BtnPrevMonth })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: BtnNextMonth })).toBeInTheDocument();
  });
});

describe('Date element of a form', () => {
  const renderElement = (props: Record<string, unknown> = {}) => {
    const onChange = vi.fn();
    renderInApp(
      <DateElement
        description="Birthday"
        path={['step', 'date']}
        rootDocument={{ data: {} }}
        stepName="step"
        onChange={onChange}
        {...props}
      />,
    );

    return onChange;
  };

  it("saves a chosen day in the schema's format", () => {
    const onChange = renderElement({ dateFormat: 'YYYY/MM/DD', value: '2024/03/10' });
    openCalendar();
    fireEvent.click(day(15));

    expect(onChange).toHaveBeenLastCalledWith('2024/03/15');
  });

  it('has no calendar when read-only', () => {
    renderElement({ readOnly: true, value: '10.03.2024' });

    expect(screen.getByText('10.03.2024')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
