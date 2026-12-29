import React from 'react';
import moment from 'moment';
import { Button, Popover, Box } from '@mui/material';
import { translate } from 'react-translate';
import { DatePicker, LocalizationProvider } from '@mui/x-date-pickers';
import type { DateValidationError } from '@mui/x-date-pickers/models';
import { AdapterMoment } from '@mui/x-date-pickers/AdapterMoment';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import DateRangeIcon from '@mui/icons-material/DateRange';
import MobileDetect from 'mobile-detect';

import usePickerAdapter from 'helpers/usePickerAdapter';

import { ReactComponent as CalendarIcon } from './../../../Message/assets/ic_calendar.svg';
import { ReactComponent as ClearIcon } from './../../../Message/assets/clear.svg';

const DATE_FORMAT = 'DD.MM.YYYY';

interface DateRangePickerProps {
  t: (key: string) => string;
  classes: Record<string, string>;
  startDate?: string;
  endDate?: string;
  onDateChange: (range: { startDate?: unknown; endDate?: unknown }) => void;
  handleClear: () => void;
}

const toMoment = (date?: string) => {
  const parsed = date ? moment(date, 'YYYY-MM-DD') : null;
  return parsed?.isValid() ? parsed : null;
};

interface DateFieldProps {
  t: (key: string) => string;
  label: string;
  value?: string;
  minDate?: string;
  maxDate?: string;
  className?: string;
  autoFocus?: boolean;
  onPick: (date: moment.Moment) => void;
}

const DateField = ({
  t,
  label,
  value,
  minDate,
  maxDate,
  className,
  autoFocus,
  onPick
}: DateFieldProps) => {
  const { getLocaleText } = usePickerAdapter();
  // Holds what is being typed or chosen; only a complete and allowed date is passed on:
  // a typed one at once, one from the calendar when the calendar closes
  const calendarOpen = React.useRef(false);
  const picked = React.useRef<moment.Moment | null>(null);
  const [date, setDate] = React.useState(() => toMoment(value));
  const [error, setError] = React.useState<DateValidationError>(null);

  React.useEffect(() => setDate(toMoment(value)), [value]);

  return (
    <DatePicker<moment.Moment>
      label={label}
      format={DATE_FORMAT}
      value={date}
      minDate={toMoment(minDate) ?? undefined}
      maxDate={toMoment(maxDate) ?? undefined}
      disableFuture={true}
      onOpen={() => {
        calendarOpen.current = true;
      }}
      // The picker's onAccept compares with the last chosen date, not with a typed one,
      // so the filtered date is compared here; on Cancel the picker first reports the old date
      onClose={() => {
        calendarOpen.current = false;
        const chosen = picked.current;
        picked.current = null;
        if (chosen && !chosen.isSame(toMoment(value), 'day')) onPick(chosen);
      }}
      onChange={(newDate, { validationError }) => {
        setDate(newDate);
        const allowed = newDate?.isValid() && !validationError ? newDate : null;
        if (calendarOpen.current) picked.current = allowed;
        else if (allowed) onPick(allowed);
      }}
      onError={setError}
      localeText={getLocaleText(DATE_FORMAT, t('DateFormatPlaceholder'))}
      slots={{ openPickerIcon: CalendarIcon }}
      slotProps={{
        textField: {
          variant: 'standard',
          className,
          autoFocus,
          // An emptied field doesn't remove the filter, so it shows the filtered date again
          onBlur: () => {
            const active = toMoment(value);
            if (active && !date?.isValid()) setDate(active);
          },
          helperText: error === 'disableFuture' ? t('ErrorDateToday') : undefined
        }
      }}
    />
  );
};

const DateRangePicker = React.memo(
  ({
    t,
    classes,
    startDate = '',
    endDate = '',
    onDateChange,
    handleClear
  }: DateRangePickerProps) => {
    const [anchorEl, setAnchorEl] = React.useState<HTMLElement | null>(null);
    const open = Boolean(anchorEl);

    const [isMobile] = React.useState(() => {
      const md = new MobileDetect(window.navigator.userAgent);
      const isMobile = !!md.mobile();
      return isMobile;
    });

    const handleButtonClick = React.useCallback((event: React.MouseEvent<HTMLElement>) => {
      setAnchorEl(event.currentTarget);
    }, []);

    const handlePopoverClose = React.useCallback(() => {
      setAnchorEl(null);
    }, []);

    const handleStartDateChange = React.useCallback(
      (date: moment.Moment) => onDateChange({ startDate: date, endDate }),
      [endDate, onDateChange]
    );

    const handleEndDateChange = React.useCallback(
      (date: moment.Moment) => onDateChange({ startDate, endDate: date }),
      [startDate, onDateChange]
    );

    const handleClearFilter = React.useCallback(() => {
      handleClear();
      handlePopoverClose();
    }, [handleClear, handlePopoverClose]);

    const outputDateRange = React.useCallback(() => {
      const formatDate = (date: string) => moment(date, 'YYYY-MM-DD').format('DD.MM.YYYY');

      if (startDate && endDate) {
        return `${formatDate(startDate)} - ${formatDate(endDate)}`;
      }

      if (startDate) {
        return `${formatDate(startDate)} - ${t('To')}`;
      }

      if (endDate) {
        return `${t('From')} - ${formatDate(endDate)}`;
      }

      return !isMobile ? t('ByDate') : null;
    }, [startDate, endDate, t]);

    return (
      <>
        <Button
          onClick={handleButtonClick}
          startIcon={isMobile ? <DateRangeIcon /> : null}
          endIcon={!isMobile ? <ArrowDropDownIcon /> : null}
          className={isMobile ? classes.mobileBtn : undefined}
        >
          {outputDateRange()}
        </Button>
        <Popover
          open={open}
          anchorEl={anchorEl}
          onClose={handlePopoverClose}
          anchorOrigin={{
            vertical: 'bottom',
            horizontal: 'left'
          }}
          transformOrigin={{
            vertical: 'top',
            horizontal: 'left'
          }}
          classes={{ paper: classes.paper }}
        >
          <Box>
            <LocalizationProvider dateAdapter={AdapterMoment} adapterLocale={moment.locale()}>
              <DateField
                t={t}
                label={t('From')}
                value={startDate}
                maxDate={endDate}
                className={classes.filterItem}
                autoFocus={true}
                onPick={handleStartDateChange}
              />

              <DateField
                t={t}
                label={t('To')}
                value={endDate}
                minDate={startDate}
                className={classes.filterItem}
                onPick={handleEndDateChange}
              />
            </LocalizationProvider>

            <Button
              onClick={handleClearFilter}
              startIcon={<ClearIcon />}
              classes={{
                root: classes.clearButton
              }}
            >
              {t('ClearFilter')}
            </Button>
          </Box>
        </Popover>
      </>
    );
  }
);

export default translate('MessageListPage')(
  DateRangePicker as never
) as unknown as React.ComponentType<Record<string, unknown>>;
