import React from 'react';
import { TranslatorProvider } from 'react-translate';
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import renderWithTheme from 'core/testHelpers/renderWithTheme';
import enGB from 'core/translation/en-GB';
import ukUA from 'application/translation/uk-UA';
import ReportTableViewer from './ReportTableViewer';

vi.mock('components/EmptyPage', () => ({ default: ({ title }: { title: string }) => <h1>{title}</h1> }));

describe('ReportTableViewer without data', () => {
  it.each([
    ['en', 'The report has no data'],
    ['uk', 'Звіт не містить даних']
  ] as const)('says so in %s', (language, expected) => {
    renderWithTheme(
      <TranslatorProvider translations={language === 'en' ? enGB : ukUA}>
        <ReportTableViewer />
      </TranslatorProvider>
    );

    expect(screen.getByRole('heading')).toHaveTextContent(expected);
  });
});
