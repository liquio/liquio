import React from 'react';
import classNames from 'classnames';
import withStyles from '@mui/styles/withStyles';
import { DesktopDatePicker } from '@mui/x-date-pickers/DesktopDatePicker';
import type { DateValidationError, PickerChangeHandlerContext, PickerValidDate } from '@mui/x-date-pickers/models';
import { Theme } from '@mui/material/styles';
import { translate } from 'react-translate';
import { Moment } from 'moment';

import setComponentsId from 'helpers/setComponentsId';
import { filterFormat } from 'helpers/humanDateFormat';
import usePickerAdapter from 'helpers/usePickerAdapter';

const defaultFormat = 'DD.MM.YYYY';
const defaultMinDate = '01.01.1900';

type AppTheme = Theme & { listBackground?: Record<string, unknown>; header?: { background?: string } };

const styles = (theme: AppTheme) => ({
  dateContainer: {
    marginTop: 0,
    '& > label': {
      fontSize: 16,
      lineHeight: '18px',
      [theme.breakpoints.down('md')]: {
        fontSize: 13
      }
    }
  },
  dateContainerWrapperDark: {
    width: '100%'
  },
  darkThemeRoot: {
    padding: 17,
    ...theme.listBackground
  },
  dateContainerDark: {
    margin: 0
  },
  darkThemeLabel: {
    width: '100%',
    background: theme?.header?.background,
    borderRadius: '4px 4px 0px 0px',
    '& fieldset': {
      borderRadius: '4px 4px 0px 0px',
      borderColor: 'transparent',
      '& span': {
        display: 'none'
      }
    }
  },
  underlineThemeLabel: {
    paddingLeft: 7
  },
  errorIcon: {
    '& svg': {
      fill: '#f44336'
    }
  },
  labelText: {
    '& .MuiFormLabel-root': {
      paddingRight: 34
    }
  }
});

interface CustomDatePickerProps {
  classes: Record<string, string>;
  setId?: (elementName: string) => string;
  t: (key: string, params?: Record<string, unknown>) => string;
  onChange: (value: string) => void;
  date?: Date | string;
  incomingFormat?: string;
  id?: number | string;
  label?: React.ReactNode;
  error?: string | boolean;
  helperText?: string;
  minDate?: Date | string | Moment | null;
  maxDate?: Date | string | Moment | null;
  margin?: 'none' | 'dense' | 'normal';
  fullWidth?: boolean;
  darkTheme?: boolean;
  allowedDays?: string[];
  disabledDays?: string[];
}

const CustomDatePicker = ({
  classes,
  setId,
  t,
  onChange,
  date = '',
  incomingFormat = filterFormat,
  id = '',
  label = '',
  error = '',
  helperText = '',
  minDate = '',
  maxDate = '',
  margin = 'normal',
  fullWidth = true,
  darkTheme = false,
  allowedDays,
  disabledDays,
}: CustomDatePickerProps) => {
  const { toMoment, toPicker, fromPicker, getLocaleText } = usePickerAdapter();

  const parsedDate = toMoment(date, incomingFormat);
  const dateKey = parsedDate ? parsedDate.format(defaultFormat) : String(date || '');
  const min = toMoment(minDate, incomingFormat) || toMoment(defaultMinDate, defaultFormat);
  const max = toMoment(maxDate, incomingFormat);
  const minError = () => t('MinDateError', { date: min?.format(defaultFormat) });
  const maxError = () => t('MaxDateError', { date: max?.format(defaultFormat) });

  // The field keeps what is typed; only a changed `date` prop replaces it.
  const [value, setValue] = React.useState(() => toPicker(date, incomingFormat));
  const [inputError, setInputError] = React.useState('');
  const [shownKey, setShownKey] = React.useState(dateKey);

  if (dateKey !== shownKey) {
    setShownKey(dateKey);
    setValue(toPicker(date, incomingFormat));
    setInputError('');
  }

  const getDateError = () => {
    if (!date) {
      if (!error) return '';
      return typeof error === 'string' ? error : helperText;
    }
    if (!parsedDate) return t('FormatError');
    if (parsedDate.isBefore(min, 'day')) return minError();
    if (max && parsedDate.isAfter(max, 'day')) return maxError();
    return '';
  };

  const shownError = inputError || getDateError();

  const handleChange = (
    newValue: PickerValidDate | null,
    { validationError }: PickerChangeHandlerContext<DateValidationError>,
  ) => {
    setValue(newValue);

    if (!newValue) {
      setInputError('');
      onChange('');
      return;
    }

    const picked = fromPicker(newValue);

    if (!picked.isValid() || validationError === 'invalidDate') {
      setInputError(t('FormatError'));
    } else if (validationError === 'minDate') {
      setInputError(minError());
    } else if (validationError === 'maxDate' && max) {
      setInputError(maxError());
    } else {
      setInputError('');
      onChange(picked.format(incomingFormat));
    }
  };

  const disableDate = (day: PickerValidDate) => {
    const text = fromPicker(day).format(defaultFormat);
    if (allowedDays?.length) return !allowedDays.includes(text);
    return !!disabledDays?.includes(text);
  };

  const pickerId = setId ? setId(`date-picker ${id}`) : setComponentsId('date-picker')(` ${id} `);

  return (
    <div
      className={classNames({
        [classes.dateContainerWrapperDark]: darkTheme,
      })}
    >
      <DesktopDatePicker
        label={label || t('Label')}
        format={defaultFormat}
        value={value}
        onChange={handleChange}
        minDate={toPicker(min, defaultFormat) ?? undefined}
        maxDate={toPicker(max, defaultFormat) ?? undefined}
        shouldDisableDate={disableDate}
        disableHighlightToday={true}
        localeText={getLocaleText(defaultFormat)}
        slotProps={{
          field: { clearable: true },
          clearButton: { 'aria-label': t('ClearInputBtn'), title: t('ClearInputBtn') },
          textField: {
            id: pickerId,
            variant: darkTheme ? 'outlined' : 'standard',
            margin,
            fullWidth,
            error: !!shownError || !!error,
            helperText: shownError || helperText,
            className: classNames(classes.dateContainer, classes.labelText, {
              [classes.darkThemeLabel]: darkTheme,
              [classes.dateContainerDark]: darkTheme,
              [classes.errorIcon]: !!error,
            }),
            ...(darkTheme ? { InputProps: { className: classes.underlineThemeLabel } } : {}),
          },
        }}
      />
    </div>
  );
};

const styled = withStyles(styles)(CustomDatePicker as never);

export default translate('DatePicker')(styled as never) as unknown as React.ComponentType<
  Record<string, unknown>
>;
