import { TextFieldProps } from '@mui/material/TextField';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import type { Moment } from 'moment';
import React from 'react';
import { useTranslate } from 'react-translate';

import usePickerAdapter from 'helpers/usePickerAdapter';

const dateFormat = 'YYYY-MM-DD';

interface DateFilterPickerProps {
  /** A text that starts with `YYYY-MM-DD`; anything else leaves the field empty */
  value?: string | null;
  /** `null` when the field is cleared */
  onChange: (date: Moment | null) => void;
  label?: React.ReactNode;
  className?: string;
  clearable?: boolean;
  disableFuture?: boolean;
  minDate?: string | null;
  textFieldProps?: Partial<TextFieldProps>;
}

/** Date picker of a filter that keeps its date as text. */
const DateFilterPicker = ({
  value,
  onChange,
  label,
  className,
  clearable = false,
  disableFuture = false,
  minDate,
  textFieldProps
}: DateFilterPickerProps) => {
  const t = useTranslate('DatePicker');
  const { toPicker, fromPicker, getLocaleText } = usePickerAdapter();

  // The same object for the same text, so a date that is being typed is kept
  const date = React.useMemo(() => toPicker(value, dateFormat), [value]);

  return (
    <DatePicker
      label={label}
      className={className}
      format={dateFormat}
      value={date}
      disableFuture={disableFuture}
      minDate={toPicker(minDate, dateFormat) ?? undefined}
      disableHighlightToday={true}
      localeText={getLocaleText(dateFormat)}
      onChange={(newDate, { validationError }) => {
        if (!newDate) {
          onChange(null);
          return;
        }

        const picked = fromPicker(newDate);

        // A date that is still being typed is not passed on
        if (picked.isValid() && !validationError) {
          onChange(picked);
        }
      }}
      slotProps={{
        field: { clearable },
        clearButton: { 'aria-label': t('ClearInputBtn'), title: t('ClearInputBtn') },
        textField: { variant: 'outlined', ...textFieldProps }
      }}
    />
  );
};

export default DateFilterPicker;
