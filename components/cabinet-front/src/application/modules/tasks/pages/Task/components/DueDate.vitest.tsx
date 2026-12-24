import React from 'react';
import { screen } from '@testing-library/react';
import { AdapterMoment } from '@mui/x-date-pickers/AdapterMoment';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { TranslatorProvider } from 'react-translate';
import { describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
import enGB from 'translation/en-GB';
import ukUA from 'translation/uk-UA';
import DueDate from './DueDate';

vi.mock('react-redux', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  connect: () => (component: unknown) => component
}));
vi.mock('application/actions/task', () => ({ setTaskDueDate: vi.fn() }));
vi.mock('layouts/LeftSidebar', () => ({
  Content: ({ children }: { children: React.ReactNode }) => <div>{children}</div>
}));
vi.mock('helpers/checkAccess', () => ({ default: () => true }));

// `translate` keeps one translator per plural locale, and both files declare `en`
const languages = [
  ['English', enGB],
  ['Ukrainian', { ...ukUA, locale: 'fr' }]
] as const;

const renderDueDate = (texts: unknown, task: Record<string, unknown>) =>
  renderWithTheme(
    <TranslatorProvider translations={texts as never}>
      <LocalizationProvider dateAdapter={AdapterMoment}>
        <React.Suspense fallback={null}>
          <DueDate task={{ id: 1, ...task }} template={{ jsonSchema: {} }} />
        </React.Suspense>
      </LocalizationProvider>
    </TranslatorProvider>
  );

describe('due date labels', () => {
  it.each(languages)('are translated on the date picker in %s', async (_language, texts) => {
    renderDueDate(texts, {});

    // The picker is loaded lazily
    const picker = await screen.findByLabelText(texts.DatePicker.DueDate, {}, { timeout: 10000 });
    expect(picker).toBeInTheDocument();
  });

  it.each(languages)('are translated for a finished task in %s', (_language, texts) => {
    renderDueDate(texts, { dueDate: '2030-01-02T03:04:00', finished: true });

    expect(screen.getByText(`${texts.TaskPage.DueDate}: 02.01.2030 03:04`)).toBeInTheDocument();
  });
});
