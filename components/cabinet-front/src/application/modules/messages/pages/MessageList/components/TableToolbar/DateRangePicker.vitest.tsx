import React from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { TranslatorProvider } from 'react-translate';
import moment from 'moment';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
import enGB from 'translation/en-GB';
import TaskToolbar from 'modules/tasks/pages/TaskList/components/TableToolbar';
import MessageToolbar from '.';
import DateRangePickerRaw from './DateRangePicker';

vi.mock('helpers/configLoader', () => ({
  getConfig: () => ({ application: {} }),
  loadConfig: vi.fn()
}));
vi.mock('store', () => ({
  default: { getState: () => ({ auth: { info: {} } }), dispatch: vi.fn(), subscribe: vi.fn() },
  history: {}
}));

const DateRangePicker = DateRangePickerRaw as unknown as React.ComponentType<
  Record<string, unknown>
>;

const texts = enGB.MessageListPage;

let finePointer = true;

beforeEach(() => {
  finePointer = true;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2024, 4, 15, 12));
  // A fine pointer gets the desktop picker, with a typed field and a calendar popup;
  // without it the picker is the mobile dialog with Cancel and OK
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: finePointer && query.includes('pointer: fine'),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn()
  }));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const wrap = (element: React.ReactElement) => (
  <TranslatorProvider translations={enGB as never}>{element}</TranslatorProvider>
);

const renderPicker = (props: Record<string, unknown> = {}) => {
  const onDateChange = vi.fn();
  const handleClear = vi.fn();
  renderWithTheme(
    wrap(
      <DateRangePicker
        classes={{}}
        onDateChange={onDateChange}
        handleClear={handleClear}
        {...props}
      />
    )
  );
  return { onDateChange, handleClear };
};

const openRange = (name: string = texts.ByDate) =>
  fireEvent.click(screen.getByRole('button', { name }));

const calendarButtons = () =>
  screen.getAllByRole('button', { name: /^(Choose a date|Selected date)/ });

const openCalendar = (index: number) => {
  fireEvent.click(calendarButtons()[index]);
  return screen.getByRole('grid');
};

const day = (grid: HTMLElement, number: number) =>
  within(grid).getByRole('gridcell', { name: String(number) });

const closeCalendar = async () => {
  fireEvent.keyDown(screen.getByRole('grid'), { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('grid')).not.toBeInTheDocument());
};

const inputs = () => screen.getAllByRole('textbox') as HTMLInputElement[];

const day10 = (value: unknown) => moment(value as moment.Moment).format('YYYY-MM-DD');

describe('DateRangePicker', () => {
  it.each([
    ['without dates', {}, texts.ByDate],
    ['with dates', { startDate: '2024-05-02', endDate: '2024-05-10' }, '02.05.2024 - 10.05.2024']
  ])('opens both calendars %s', async (_case, props, name) => {
    renderPicker(props);
    openRange(name);

    expect(inputs()).toHaveLength(2);
    expect(openCalendar(0)).toBeInTheDocument();
    await closeCalendar();
    expect(openCalendar(1)).toBeInTheDocument();
  });

  it('passes a chosen start and end day on', async () => {
    const { onDateChange } = renderPicker();
    openRange();

    fireEvent.click(day(openCalendar(0), 3));
    await waitFor(() => expect(screen.queryByRole('grid')).not.toBeInTheDocument());
    fireEvent.click(day(openCalendar(1), 9));

    expect(day10(onDateChange.mock.calls[0][0].startDate)).toBe('2024-05-03');
    expect(day10(onDateChange.mock.lastCall![0].endDate)).toBe('2024-05-09');
  });

  it('allows no end before the start and no day in the future', async () => {
    renderPicker({ startDate: '2024-05-08' });
    openRange('08.05.2024 - ' + texts.To);

    const start = openCalendar(0);
    expect(day(start, 15)).toBeEnabled();
    expect(day(start, 16)).toBeDisabled();
    await closeCalendar();
    const end = openCalendar(1);
    expect(day(end, 7)).toBeDisabled();
    expect(day(end, 8)).toBeEnabled();
    expect(day(end, 16)).toBeDisabled();
  });

  // The end field: the start one takes the focus, so it expects one part of a date at a time
  it('passes a typed day on and refuses one in the future', () => {
    const { onDateChange } = renderPicker();
    openRange();

    fireEvent.change(inputs()[1], { target: { value: '20.05.2024' } });
    expect(onDateChange).not.toHaveBeenCalled();
    expect(screen.getByText(texts.ErrorDateToday)).toBeInTheDocument();

    fireEvent.change(inputs()[1], { target: { value: '04.05.2024' } });
    expect(day10(onDateChange.mock.lastCall![0].endDate)).toBe('2024-05-04');
    expect(screen.queryByText(texts.ErrorDateToday)).not.toBeInTheDocument();
  });

  it('gives an emptied field its date back when it loses the focus', () => {
    const { onDateChange } = renderPicker({ endDate: '2024-05-04' });
    openRange(texts.From + ' - 04.05.2024');

    fireEvent.change(inputs()[1], { target: { value: '' } });
    fireEvent.blur(inputs()[1]);

    expect(inputs()[1].value).toBe('04.05.2024');
    expect(onDateChange).not.toHaveBeenCalled();
  });

  it('gives a field with a deleted day its date back when it loses the focus', () => {
    const { onDateChange } = renderPicker({ endDate: '2024-05-04' });
    openRange(texts.From + ' - 04.05.2024');

    // Deletes the first part of the date, the day
    fireEvent.focus(inputs()[1]);
    inputs()[1].setSelectionRange(0, 0);
    fireEvent.click(inputs()[1]);
    fireEvent.keyDown(inputs()[1], { key: 'Delete' });
    expect(inputs()[1].value).toBe('dd.05.2024');
    fireEvent.blur(inputs()[1]);

    expect(inputs()[1].value).toBe('04.05.2024');
    expect(onDateChange).not.toHaveBeenCalled();
  });

  it('clears the range', () => {
    const { handleClear } = renderPicker({ startDate: '2024-05-02' });
    openRange('02.05.2024 - ' + texts.To);

    fireEvent.click(screen.getByRole('button', { name: texts.ClearFilter }));

    expect(handleClear).toHaveBeenCalledTimes(1);
  });
});

describe('DateRangePicker on a touch device', () => {
  beforeEach(() => {
    finePointer = false;
  });

  const openDialog = (index: number) => {
    fireEvent.click(inputs()[index]);
    return within(screen.getByRole('dialog')).getByRole('grid');
  };

  const press = async (name: string) => {
    fireEvent.click(screen.getByRole('button', { name }));
    await waitFor(() => expect(screen.queryByRole('grid')).not.toBeInTheDocument());
  };

  it.each([
    ['an empty field', {}, texts.ByDate],
    ['a set field', { startDate: '2024-05-02' }, '02.05.2024 - ' + texts.To]
  ])('leaves %s and the filter as they were on Cancel', async (_case, props, name) => {
    const { onDateChange } = renderPicker(props);
    openRange(name);
    const shown = inputs()[0].value;

    fireEvent.click(day(openDialog(0), 3));
    await press(enGB.DatePicker.Cancel);

    expect(onDateChange).not.toHaveBeenCalled();
    expect(inputs()[0].value).toBe(shown);
  });

  it('passes a chosen day on only after OK', async () => {
    const { onDateChange } = renderPicker();
    openRange();

    fireEvent.click(day(openDialog(0), 3));
    expect(onDateChange).not.toHaveBeenCalled();
    await press('OK');

    expect(onDateChange).toHaveBeenCalledTimes(1);
    expect(day10(onDateChange.mock.calls[0][0].startDate)).toBe('2024-05-03');
    expect(inputs()[0].value).toBe('03.05.2024');
  });
});

describe.each([
  ['message list', MessageToolbar],
  ['task list', TaskToolbar]
])('date range of the %s', (_case, Toolbar) => {
  const Loose = Toolbar as React.ComponentType<Record<string, unknown>>;

  const renderWithParent = () => {
    const onFilterChange = vi.fn();
    const Parent = () => {
      const [filters, setFilters] = React.useState({});
      return (
        <Loose
          filters={filters}
          actions={{
            onFilterChange: (next: Record<string, unknown>) => {
              onFilterChange(next);
              setFilters(next);
            }
          }}
        />
      );
    };
    renderWithTheme(wrap(<Parent />));
    openRange();
    return onFilterChange;
  };

  it('applies a day chosen in the calendar that was active before a typed one', async () => {
    const onFilterChange = renderWithParent();
    const chooseEnd = async (number: number) => {
      fireEvent.click(day(openCalendar(1), number));
      await waitFor(() => expect(screen.queryByRole('grid')).not.toBeInTheDocument());
    };

    await chooseEnd(2);
    fireEvent.change(inputs()[1], { target: { value: '04.05.2024' } });
    expect(onFilterChange).toHaveBeenLastCalledWith({ to_created_at: '2024-05-04' });
    await chooseEnd(2);

    expect(onFilterChange).toHaveBeenLastCalledWith({ to_created_at: '2024-05-02' });
    expect(inputs()[1].value).toBe('02.05.2024');
    expect(screen.getByText(`${texts.From} - 02.05.2024`)).toBeInTheDocument();
  });

  it('shows a chosen range again when the parent passes it back', async () => {
    const onFilterChange = renderWithParent();

    fireEvent.click(day(openCalendar(0), 3));
    await waitFor(() => expect(screen.queryByRole('grid')).not.toBeInTheDocument());
    fireEvent.click(day(openCalendar(1), 9));

    expect(onFilterChange).toHaveBeenLastCalledWith({
      from_created_at: '2024-05-03',
      to_created_at: '2024-05-09'
    });
    expect(inputs().map(({ value }) => value)).toEqual(['03.05.2024', '09.05.2024']);
    expect(screen.getByText('03.05.2024 - 09.05.2024')).toBeInTheDocument();
  });
});
