import React from 'react';
import { renderHook } from '@testing-library/react';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { DesktopDatePicker } from '@mui/x-date-pickers/DesktopDatePicker';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { TranslatorProvider, useTranslate } from 'react-translate';
import { describe, expect, it } from 'vitest';

import usePickerAdapter from 'helpers/usePickerAdapter';
import renderWithTheme from 'core/testHelpers/renderWithTheme';
import deDE from 'translation/de-DE';
import enGB from 'translation/en-GB';
import frFR from 'translation/fr-FR';
import nlNL from 'translation/nl-NL';
import ukUA from 'translation/uk-UA';

const Providers = ({ texts, children }: { texts: unknown; children?: React.ReactNode }) => (
  <TranslatorProvider translations={texts as never}>
    <LocalizationProvider dateAdapter={AdapterDayjs}>{children}</LocalizationProvider>
  </TranslatorProvider>
);

const Field = ({ source }: { source: 'Mask' | 'DatePlaceholder' }) => {
  const { getLocaleText } = usePickerAdapter();
  const t = useTranslate('Elements');
  const mask = source === 'DatePlaceholder' ? t('DatePlaceholder') : undefined;

  return <DesktopDatePicker format="DD.MM.YYYY" localeText={getLocaleText('DD.MM.YYYY', mask)} />;
};

describe('usePickerAdapter', () => {
  // `translate` keeps one translator per plural locale, and two files declare `en`
  it.each([
    ['de-DE', deDE, 'de', 'tt.mm.jjjj', 'TT.MM.JJJJ'],
    ['en-GB', enGB, 'en', 'dd.mm.yyyy', 'DD.MM.YYYY'],
    ['fr-FR', frFR, 'fr', 'jj.mm.aaaa', 'JJ.MM.AAAA'],
    ['nl-NL', nlNL, 'nl', 'dd.mm.jjjj', 'DD.MM.JJJJ'],
    ['uk-UA', ukUA, 'pl', 'дд.мм.рррр', 'ДД.ММ.РРРР'],
  ])('shows day, month and year placeholders in %s', (_name, file, locale, placeholder, mask) => {
    const texts = { ...file, locale };
    const show = (source: 'Mask' | 'DatePlaceholder') =>
      renderWithTheme(
        <Providers texts={texts}>
          <Field source={source} />
        </Providers>,
      ).container.querySelector('input');

    expect(show('DatePlaceholder')).toHaveAttribute('placeholder', placeholder);
    expect(show('Mask')).toHaveAttribute('placeholder', mask);
  });

  it.each([
    ['10.03.2024', 'DD.MM.YYYY HH:mm', '2024-03-10'],
    ['1.3.2024', 'DD.MM.YYYY', '2024-03-01'],
    ['2010-03-05', 'DD.MM.YYYY', '2010-03-05'],
    ['2024-03-05', 'YYYY/MM/DD', '2024-03-05'],
  ])('reads %s with format %s', (text, format, expected) => {
    const { result } = renderHook(() => usePickerAdapter(), {
      wrapper: ({ children }) => <Providers texts={enGB}>{children}</Providers>,
    });

    expect(result.current.toMoment(text, format)?.format('YYYY-MM-DD')).toBe(expected);
  });
});
