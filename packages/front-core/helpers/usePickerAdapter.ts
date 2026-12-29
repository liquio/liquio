import { useTranslate } from 'react-translate';
import moment, { Moment } from 'moment';
import { useUtils } from '@mui/x-date-pickers/internals';
import type { PickerValidDate } from '@mui/x-date-pickers/models';

/**
 * Date texts are read and written with moment, while the pickers accept only the
 * date objects of their adapter. Also gives the pickers' texts in the page language.
 */
export default function usePickerAdapter() {
  const utils = useUtils<PickerValidDate>();
  const t = useTranslate('DatePicker');

  /** `null` for an empty or unreadable date. Limits may also come as `YYYY-MM-DD`. */
  const toMoment = (date: unknown, format: string): Moment | null => {
    if (!date || date instanceof Error) return null;

    // Only an ISO text is read as one: `10.03.2024` would otherwise pass for one too
    const isIso = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(date) && !format.startsWith('Y');
    const parsed =
      typeof date === 'string'
        ? moment(date, isIso ? 'YYYY-MM-DD' : format)
        : moment(date as Moment | Date);

    return parsed.isValid() ? parsed : null;
  };

  const toPicker = (date: unknown, format: string): PickerValidDate | null => {
    const parsed = toMoment(date, format);

    return parsed ? utils.date(parsed.format('YYYY-MM-DDTHH:mm:ss')) : null;
  };

  const fromPicker = (date: PickerValidDate): Moment => moment(utils.toJsDate(date));

  /** `mask` is the placeholder of an empty field in the order day, month, year. */
  const getLocaleText = (format: string, mask: string = t('Mask')) => {
    // Locales separate the parts differently: `dd.mm.yyyy`, `tt/mm/jjjj`
    const [day, month, year] = mask.split(/[^\p{L}]+/u);

    return {
      previousMonth: t('BtnPrevMonth'),
      nextMonth: t('BtnNextMonth'),
      cancelButtonLabel: t('Cancel'),
      datePickerToolbarTitle: t('ChooseLabelData'),
      openDatePickerDialogue: (date: PickerValidDate | null) => {
        const selected = date && fromPicker(date);

        return selected && selected.isValid()
          ? t('LabelData', { date: selected.format(format) })
          : t('ChooseLabelData');
      },
      fieldDayPlaceholder: () => day,
      // A month written out in letters is shown as `MMMM`
      fieldMonthPlaceholder: ({ contentType }: { contentType: string }) =>
        contentType === 'letter' ? month + month : month,
      fieldYearPlaceholder: () => year,
    };
  };

  return { toMoment, toPicker, fromPicker, getLocaleText };
}
