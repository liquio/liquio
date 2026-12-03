import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, waitFor, within } from '@testing-library/react';
import dayjs from 'dayjs';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';

import renderWithTranslations from '../../testHelpers/renderWithTranslations';
import CustomDatePicker from 'components/CustomInput/CustomDatePicker';

const translations = {
  locale: 'en',
  DatePicker: { Clear: 'Clear date', ACCEPT: 'Accept', BtnPrevMonth: 'Prev month', BtnNextMonth: 'Next month' },
};

type Props = Partial<ComponentProps<typeof CustomDatePicker>>;

const buildUi = (props: Props, onChange: () => void, handleNextStep: () => void) => (
  <LocalizationProvider dateAdapter={AdapterDayjs}>
    <CustomDatePicker label="Birthday" setId={(name) => `id-${name}`} onChange={onChange} handleNextStep={handleNextStep} {...props} />
  </LocalizationProvider>
);

const renderPicker = (props: Props = {}) => {
  const onChange = vi.fn();
  const handleNextStep = vi.fn();
  const utils = renderWithTranslations(buildUi(props, onChange, handleNextStep), translations);
  const input = utils.container.querySelector('input') as HTMLInputElement;
  const rerenderPicker = (nextProps: Props) => utils.rerender(buildUi(nextProps, onChange, handleNextStep));
  return { ...utils, onChange, handleNextStep, input, rerenderPicker };
};

// The text format accepted when typing a date depends on the picker version (MM/DD/YYYY on v5), so every
// typed entry goes through this helper.
const enterDate = (input: HTMLInputElement, text: string) => {
  fireEvent.change(input, { target: { value: text } });
};

const getDialog = () => document.body.querySelector('[role="dialog"]') as HTMLElement;

describe('CustomDatePicker', () => {
  beforeEach(() => {
    // React warns about the lowercase `autocomplete` input prop and MUI about the unknown v4 props.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  describe('contract', () => {
    it('renders the label and the autocomplete/placeholder attributes', () => {
      const { input, getByText } = renderPicker();
      expect(getByText('Birthday')).toBeInTheDocument();
      expect(input).toHaveAttribute('autocomplete', 'off');
      expect(input).toHaveAttribute('placeholder', '');
    });

    it('uses the default label "default" when no label is given', () => {
      const { getByText } = renderPicker({ label: undefined });
      expect(getByText('default')).toBeInTheDocument();
    });

    it('shows neither the clear nor the accept button without a value', () => {
      const { queryByRole } = renderPicker();
      expect(queryByRole('button', { name: 'Clear date' })).toBeNull();
      expect(queryByRole('button', { name: 'Accept' })).toBeNull();
    });

    it('calls onChange with the date formatted as DD/MM/YYYY by default', () => {
      const { input, onChange } = renderPicker();
      enterDate(input, '01/02/1990');
      expect(onChange).toHaveBeenLastCalledWith('02/01/1990');
    });

    it('formats the value with a custom dateFormat', () => {
      const { input, onChange } = renderPicker({ dateFormat: 'YYYY-MM-DD' });
      enterDate(input, '01/02/1990');
      expect(onChange).toHaveBeenLastCalledWith('1990-01-02');
    });

    it('shows the accept button once a date is chosen, and it calls handleNextStep', () => {
      const { input, getByRole, handleNextStep } = renderPicker();
      enterDate(input, '01/02/1990');
      const accept = getByRole('button', { name: 'Accept' });
      fireEvent.click(accept);
      expect(handleNextStep).toHaveBeenCalledTimes(1);
    });

    it('shows the clear and accept buttons for a value given as a string or a dayjs', () => {
      const fromString = renderPicker({ value: '01/02/1990' });
      expect(fromString.getByRole('button', { name: 'Clear date' })).toBeInTheDocument();
      expect(fromString.getByRole('button', { name: 'Accept' })).toBeInTheDocument();
      fromString.unmount();
      const fromDayjs = renderPicker({ value: dayjs('1991-03-04') });
      expect(fromDayjs.getByRole('button', { name: 'Accept' })).toBeInTheDocument();
    });

    it('treats an empty value as no date', () => {
      const { queryByRole } = renderPicker({ value: '' });
      expect(queryByRole('button', { name: 'Accept' })).toBeNull();
      expect(queryByRole('button', { name: 'Clear date' })).toBeNull();
    });

    it('hides the accept button for the string "Invalid Date"', () => {
      const { queryByRole } = renderPicker({ value: 'Invalid Date' });
      expect(queryByRole('button', { name: 'Accept' })).toBeNull();
    });

    it('clears the date: onChange("") and both buttons go away', () => {
      const { getByRole, queryByRole, onChange } = renderPicker({ value: '01/02/1990' });
      fireEvent.click(getByRole('button', { name: 'Clear date' }));
      expect(onChange).toHaveBeenLastCalledWith('');
      expect(queryByRole('button', { name: 'Accept' })).toBeNull();
      expect(queryByRole('button', { name: 'Clear date' })).toBeNull();
    });

    it('opens the calendar when the input is clicked and closes it on Escape', async () => {
      const { input } = renderPicker({ value: '01/02/1990' });
      expect(getDialog()).toBeNull();
      fireEvent.click(input);
      expect(getDialog()).toBeInTheDocument();
      fireEvent.keyDown(getDialog(), { key: 'Escape' });
      await waitFor(() => expect(getDialog()).toBeNull());
    });

    it('calls onChange with the formatted value when a day is picked in the calendar', () => {
      const { input, onChange } = renderPicker({ value: '01/02/1990' });
      fireEvent.click(input);
      fireEvent.click(within(getDialog()).getByRole('gridcell', { name: '15' }));
      expect(onChange).toHaveBeenLastCalledWith('15/01/1990');
    });

    it('disables days after maxDate', () => {
      const { input } = renderPicker({ value: '01/02/1990', maxDate: dayjs('1990-01-10') });
      fireEvent.click(input);
      expect(within(getDialog()).getByRole('gridcell', { name: '10' })).not.toBeDisabled();
      expect(within(getDialog()).getByRole('gridcell', { name: '11' })).toBeDisabled();
    });

    it('disables days before minDate', () => {
      const { input } = renderPicker({ value: '01/20/1990', minDate: dayjs('1990-01-10') });
      fireEvent.click(input);
      expect(within(getDialog()).getByRole('gridcell', { name: '9' })).toBeDisabled();
      expect(within(getDialog()).getByRole('gridcell', { name: '10' })).not.toBeDisabled();
    });

    it('enables all days by default (minDate null, maxDate undefined)', () => {
      const { input } = renderPicker({ value: '01/15/1990' });
      fireEvent.click(input);
      expect(within(getDialog()).getByRole('gridcell', { name: '1' })).not.toBeDisabled();
      expect(within(getDialog()).getByRole('gridcell', { name: '31' })).not.toBeDisabled();
    });

    it('does not follow a new value prop after mount (state is initialised once)', () => {
      const { rerenderPicker, queryByRole } = renderPicker();
      rerenderPicker({ value: '01/02/1990' });
      expect(queryByRole('button', { name: 'Accept' })).toBeNull();
      expect(queryByRole('button', { name: 'Clear date' })).toBeNull();
    });
  });

  // Behaviour of the installed @mui/x-date-pickers v5. The component passes v4-style props through a loose
  // cast, so the picker ignores `format` (it uses its own MM/DD/YYYY input format) and the translated arrow
  // labels, while onChange formats with `dateFormat`. Expected to change on the bump.
  describe('v5 quirks', () => {
    it('gives the input role=button and tabindex=0', () => {
      const { input } = renderPicker();
      expect(input).toHaveAttribute('role', 'button');
      expect(input).toHaveAttribute('tabindex', '0');
      expect(input.value).toBe('');
    });

    it('renders the input value as MM/DD/YYYY, ignoring `format`', () => {
      expect(renderPicker({ value: '01/02/1990' }).input.value).toBe('01/02/1990');
      document.body.innerHTML = '';
      expect(renderPicker({ value: dayjs('1991-03-04') }).input.value).toBe('03/04/1991');
    });

    it('parses typed text as MM/DD/YYYY and clearing empties the input', () => {
      const { input, getByRole } = renderPicker();
      enterDate(input, '01/02/1990');
      expect(input.value).toBe('01/02/1990');
      fireEvent.click(getByRole('button', { name: 'Clear date' }));
      expect(input.value).toBe('');
    });

    // Observed on v5: an unparseable string reaches onChange as '' or 'Invalid Date' depending on the
    // adapter; only the stable part is asserted: the accept button never appears.
    it('does not offer accept for an unparseable typed string', () => {
      const { input, queryByRole } = renderPicker();
      enterDate(input, 'not a date');
      expect(queryByRole('button', { name: 'Accept' })).toBeNull();
    });

    // leftArrowButtonProps/rightArrowButtonProps are v4 props, so the translated labels never apply.
    it('keeps the picker default arrow labels (the translated arrow labels are ignored)', () => {
      const { input } = renderPicker({ value: '01/02/1990' });
      fireEvent.click(input);
      const dialog = getDialog();
      expect(within(dialog).getByLabelText('Previous month')).toBeInTheDocument();
      expect(within(dialog).getByLabelText('Next month')).toBeInTheDocument();
      expect(within(dialog).queryByLabelText('Prev month')).toBeNull();
      expect(within(dialog).getByText('January 1990')).toBeInTheDocument();
    });

    it('wraps the picker in the relative container and gives the field the inputWrap class', () => {
      const { container } = renderPicker({ name: 'birthday' });
      expect(container.querySelector('[class*="KeyboardDatePicker-inputWrap"]')).toBeInTheDocument();
      expect(container.firstElementChild?.className).toMatch(/KeyboardDatePicker-relative-\d+/);
    });
  });
});
