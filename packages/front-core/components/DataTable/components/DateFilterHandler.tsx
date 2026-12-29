import React from 'react';
import { translate } from 'react-translate';
import classNames from 'classnames';
import moment from 'moment';
import { Paper } from '@mui/material';
import { Theme } from '@mui/material/styles';
import withStyles from '@mui/styles/withStyles';
import { DesktopDatePicker } from '@mui/x-date-pickers/DesktopDatePicker';
import DateRangeIcon from '@mui/icons-material/DateRange';

import FilterHandler, { type FilterHandlerProps } from 'components/DataTable/components/FilterHandler';
import usePickerAdapter from 'helpers/usePickerAdapter';

const valueFormat = 'YYYY-MM-DD';

const styles = (theme: Theme) => ({
  root: {
    display: 'flex',
    padding: 8
  },
  focuses: {
    '& fieldset': {
      borderColor: theme.palette.primary.main,
      borderWidth: 2
    }
  }
});

interface DateFilterPickerProps {
  value: string;
  onChange?: (value: string) => void;
  className: string;
}

const DateFilterPicker = ({
  value,
  onChange,
  className,
  darkTheme,
}: DateFilterPickerProps & { darkTheme?: boolean }) => {
  const { toPicker, fromPicker, getLocaleText } = usePickerAdapter();

  // The same object for the same text, so a date that is being typed is kept
  const date = React.useMemo(() => toPicker(value, valueFormat), [value]);

  return (
    <DesktopDatePicker
      value={date}
      format={valueFormat}
      disableFuture={true}
      disableHighlightToday={true}
      localeText={getLocaleText(valueFormat)}
      onChange={(newDate, { validationError }) => {
        if (!newDate) {
          onChange?.('');
          return;
        }

        const picked = fromPicker(newDate);

        if (picked.isValid() && !validationError) {
          onChange?.(picked.format(valueFormat));
        }
      }}
      slotProps={{
        textField: {
          variant: darkTheme ? 'outlined' : 'standard',
          margin: 'normal',
          className,
        },
      }}
    />
  );
};

class DateFilterHandler extends FilterHandler {
  static defaultProps: Partial<FilterHandlerProps> = {
    ...FilterHandler.defaultProps,
    name: '',
    value: '',
    type: null,
    filterValue: null,
    onChange: () => null
  };

  renderIcon = () => {
    const { IconComponent } = this.props;

    if (IconComponent) {
      return <IconComponent />;
    }

    return <DateRangeIcon />;
  };

  renderChip = () => {
    const { name, value } = this.props;
    return [name, moment(value as string, 'YYYY-MM-DD').format('DD-MM-YYYY')].join(': ');
  };

  componentDidMount = () => {
    const { filterValue, onChange } = this.props;
    filterValue && onChange?.(filterValue);
  };

  renderHandler() {
    const { classes, onChange, value, darkTheme } = this.props as FilterHandlerProps & {
      classes: Record<string, string>;
    };

    return (
      <Paper elevation={0} className={classes.root}>
        <DateFilterPicker
          value={(value as string) || ''}
          onChange={onChange}
          darkTheme={darkTheme}
          className={classNames({ [classes.focuses]: !!darkTheme })}
        />
      </Paper>
    );
  }
}

const styled = withStyles(styles)(DateFilterHandler as never);
export default translate('DateFilterHandler')(styled as never) as unknown as React.ComponentType<
  Record<string, unknown>
>;
