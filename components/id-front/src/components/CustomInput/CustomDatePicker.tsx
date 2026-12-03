import React from 'react';
import { translate } from 'react-translate';
import type { Translate } from 'react-translate';
import { IconButton, Button } from '@mui/material';
import withStyles from '@mui/styles/withStyles';
import type { WithStyles } from '@mui/styles/withStyles';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import ClearIcon from '@mui/icons-material/ClearOutlined';
import dayjs from 'dayjs';
import customParseFormat from 'dayjs/plugin/customParseFormat';
import type { Dayjs } from 'dayjs';

dayjs.extend(customParseFormat);

const toDayjs = (input: Dayjs | string | null | undefined, format: string): Dayjs | null => {
  if (!input || input === 'Invalid Date') return null;
  const parsed = typeof input === 'string' ? dayjs(input, format) : dayjs(input);
  return parsed.isValid() ? parsed : null;
};

const styles = () => ({
  label: {
    fontWeight: 400,
    fontSize: '12px',
    lineHeight: '16px',
    marginBottom: 4,
    opacity: 0.5,
  },
  inputWrap: {
    marginBottom: 24,
  },
  relative: {
    position: 'relative' as const,
  },
});

interface KeyboardDatePickerProps extends WithStyles<typeof styles> {
  t: Translate;
  dateFormat?: string;
  name?: string;
  label?: string;
  /** Called with the formatted date, or `''` when cleared. (The old PropTypes said `object`.) */
  onChange: (value: string) => void;
  value?: Dayjs | string | null;
  minDate?: Dayjs | string | null;
  maxDate?: Dayjs | string | null;
  setId: (elementName: string) => string;
  handleNextStep: () => void;
}

const KeyboardDatePicker = ({
  t,
  classes,
  dateFormat = 'DD/MM/YYYY',
  name = 'default',
  label = 'default',
  onChange,
  value = null,
  minDate = null,
  maxDate,
  setId,
  handleNextStep,
}: KeyboardDatePickerProps) => {
  const [date, setDate] = React.useState<Dayjs | null>(() => toDayjs(value, dateFormat));
  const [open, setOpen] = React.useState(false);

  const handleChange = (newDate: Dayjs | null) => {
    onChange(newDate && newDate.isValid() ? newDate.format(dateFormat) : '');
    setDate(newDate);
  };

  return (
    <div className={classes.relative}>
      <DatePicker
        open={open}
        className={classes.inputWrap}
        onChange={handleChange}
        label={label}
        format={dateFormat}
        value={date}
        name={name}
        slotProps={{
          textField: {
            id: setId('date-picker'),
            variant: 'standard',
            onClick: () => setOpen(true),
            slotProps: {
              htmlInput: {
                autoComplete: 'off',
                placeholder: '',
                role: 'button',
                tabIndex: 0,
              },
              ...(date
                ? {
                    input: {
                      endAdornment: (
                        <IconButton onClick={() => handleChange(null)} aria-label={t('Clear')}>
                          <ClearIcon />
                        </IconButton>
                      ),
                    },
                  }
                : {}),
            },
          },
          previousIconButton: { 'aria-label': t('BtnPrevMonth') },
          nextIconButton: { 'aria-label': t('BtnNextMonth') },
        }}
        onClose={() => setOpen(false)}
        minDate={toDayjs(minDate, dateFormat) ?? undefined}
        maxDate={toDayjs(maxDate, dateFormat) ?? undefined}
      />
      {date ? (
        // The old `setId` prop on this Button is gone: MUI never reads it and React drops function-valued
        // unknown props from the DOM, so it only produced a dev-mode warning.
        <Button variant="contained" onClick={handleNextStep} aria-label={t('ACCEPT')}>
          {t('ACCEPT')}
        </Button>
      ) : null}
    </div>
  );
};

const styled = withStyles(styles)(KeyboardDatePicker);
const translated = translate('DatePicker')(styled);
export default translated;
