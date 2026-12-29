import React from 'react';
import { translate } from 'react-translate';
import { Theme } from '@mui/material/styles';
import withStyles from '@mui/styles/withStyles';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import type { DateValidationError, PickerChangeHandlerContext, PickerValidDate } from '@mui/x-date-pickers/models';
import type { Moment } from 'moment';

import usePickerAdapter from 'helpers/usePickerAdapter';

const styles = (theme: Theme) => ({
  label: {
    fontWeight: 400,
    fontSize: '12px',
    lineHeight: '16px',
    marginBottom: 4,
    color: theme?.palette?.text?.secondary,
  },
  inputWrap: {
    marginBottom: 24,
  },
  relative: {
    position: 'relative' as const,
  },
});

interface KeyboardDatePickerProps {
  t: (key: string) => string;
  classes: Record<string, string>;
  dateFormat?: string;
  name?: string;
  label?: string;
  onChange: (event: { name?: string; value: string }) => void;
  value?: Moment | string | null;
  minDate?: Moment | string | null;
}

const KeyboardDatePicker = ({
  t,
  classes,
  dateFormat = 'DD MMMM YYYY',
  name = 'default',
  label = 'default',
  onChange,
  value = null,
  minDate = null,
}: KeyboardDatePickerProps) => {
  const { toPicker, fromPicker, getLocaleText } = usePickerAdapter();
  const [date, setDate] = React.useState(() => toPicker(value, dateFormat));

  const handleChange = (
    newDate: PickerValidDate | null,
    { validationError }: PickerChangeHandlerContext<DateValidationError>,
  ) => {
    setDate(newDate);

    if (!newDate) {
      onChange({ name, value: '' });
      return;
    }

    // A date that is still being typed is not passed on
    const picked = fromPicker(newDate);

    if (picked.isValid() && !validationError) {
      onChange({ name, value: picked.format(dateFormat) });
    }
  };

  return (
    <div className={classes.relative}>
      <DatePicker
        label={t(label)}
        format={dateFormat}
        value={date}
        name={name}
        onChange={handleChange}
        minDate={toPicker(minDate, dateFormat) ?? undefined}
        closeOnSelect={true}
        localeText={getLocaleText(dateFormat)}
        slotProps={{
          field: { clearable: true },
          clearButton: { 'aria-label': t('ClearInputBtn'), title: t('ClearInputBtn') },
          textField: { variant: 'standard', className: classes.inputWrap },
        }}
      />
    </div>
  );
};

const styled = withStyles(styles)(KeyboardDatePicker as never);
const translated = translate('DatePicker')(styled as never);
export default translated as unknown as React.ComponentType<Record<string, unknown>>;
