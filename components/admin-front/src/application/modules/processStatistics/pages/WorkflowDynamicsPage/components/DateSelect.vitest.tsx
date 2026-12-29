import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { fireEvent, screen, within } from '@testing-library/react';
import React from 'react';
import { TranslatorProvider } from 'react-translate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
import en from 'core/translation/en-GB';
import DateSelect from './DateSelect';
import UntilThisMomentSelect from './UntilThisMomentSelect';

const renderInApp = (ui: React.ReactElement) =>
  renderWithTheme(
    <TranslatorProvider translations={en}>
      <LocalizationProvider dateAdapter={AdapterDayjs}>{ui}</LocalizationProvider>
    </TranslatorProvider>
  );

const openCalendar = () => {
  fireEvent.click(screen.getByRole('button', { name: /^(Choose a? ?date|Selected date)/ }));
};

const day = (number: number) => screen.getByRole('gridcell', { name: String(number) });

describe('DateSelect', () => {
  beforeEach(() => {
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
    ['NOW()', '2027-03-15'],
    ['2027-03-05', '2027-03-05'],
    ['2027-03-05 00:00:00.000', '2027-03-05'],
    ['', '']
  ])('shows %j, opens and gives YYYY-MM-DD', (value, shown) => {
    const onChange = vi.fn();
    renderInApp(<DateSelect value={value} onChange={onChange} />);

    expect(screen.getByRole('textbox')).toHaveValue(shown);
    openCalendar();
    fireEvent.click(day(10));

    expect(onChange).toHaveBeenLastCalledWith('2027-03-10');
  });

  it('does not offer a day in the future', () => {
    renderInApp(<DateSelect value="" onChange={() => {}} />);
    openCalendar();

    expect(day(15)).toBeEnabled();
    expect(day(16)).toBeDisabled();
  });

  it('shows the error at the field', () => {
    renderInApp(<DateSelect value="Invalid date" onChange={() => {}} error="Wrong date" />);

    expect(screen.getByRole('textbox')).toHaveAccessibleDescription('Wrong date');
    expect(screen.getByRole('textbox')).toHaveAttribute('aria-invalid', 'true');
  });

  it('applies a day chosen inside the period menu', () => {
    const onChange = vi.fn();
    renderInApp(<UntilThisMomentSelect value="NOW()" period="1 day" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: en.WorkflowDynamicsPage.Last24Hours }));
    openCalendar();
    fireEvent.click(day(10));
    const menu = screen.getByRole('menu', { hidden: true });
    fireEvent.click(within(menu).getByRole('button', { name: 'Apply', hidden: true }));

    expect(onChange).toHaveBeenLastCalledWith('2027-03-10 00:00:00.000');
  });
});
