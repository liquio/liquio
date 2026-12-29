import moment from 'moment';
import React from 'react';

import DateFilterPicker from 'application/components/DateFilterPicker';

interface DateSelectProps {
  value?: string;
  onChange: (value: string | null) => void;
  error?: string | null;
  // Passed by UntilThisMomentSelect.tsx alongside value/onChange but never
  // read here — matches the original .jsx, which also ignored it.
  period?: string;
}

const DateSelect = ({ value, onChange, error }: DateSelectProps) => (
  <DateFilterPicker
    value={value === 'NOW()' ? moment().format('YYYY-MM-DD') : value}
    onChange={(date) => onChange(date?.format('YYYY-MM-DD') ?? null)}
    disableFuture={true}
    textFieldProps={{ helperText: error, ...(error ? { error: true } : {}) }}
  />
);

export default DateSelect;
