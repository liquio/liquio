import { fireEvent, screen } from '@testing-library/react';
import React from 'react';
import { Provider } from 'react-redux';
import { TranslatorProvider } from 'react-translate';
import { createStore } from 'redux';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import uk from 'application/translation/uk-UA';
import renderWithTheme from 'core/testHelpers/renderWithTheme';
import en from 'core/translation/en-GB';
import StatisticsPage from './index';

const reportNames = vi.hoisted(() => [
  'Set the event due date to "in 10 minutes"',
  'List of processes with errors (construction processes as an example)',
  'Processes that passed an event without a result, for a period',
  'Committed processes for all time',
  'Committed processes for a period',
  'Sole proprietor processes without a status',
  'Process dynamics'
]);

vi.mock('core/helpers/configLoader', () => ({ getConfig: () => ({ application: {} }) }));

vi.mock('application/actions/processStatistics', () => ({
  requestStatistics: () => ({
    type: 'REQUEST_STATISTICS',
    then: (resolve: (reports: unknown) => void) =>
      resolve(reportNames.map((name, index) => ({ reportId: `report-${index}`, name })))
  }),
  requestStatisticsById: vi.fn()
}));

vi.mock('hooks/asModulePage', () => ({ default: (Page: React.ComponentType) => Page }));

vi.mock('layouts/LeftSidebar', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>
}));

const Page = StatisticsPage as React.ComponentType<{ title: string }>;

describe('StatisticsPage', () => {
  beforeEach(() => {
    localStorage.clear();
    // jsdom has no canvas, which the report list uses to measure the chosen text
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      measureText: () => ({ width: 0 })
    } as never);
  });

  it.each([
    ['English', en],
    ['Ukrainian', uk]
  ])('lists the report names in %s', async (_language, translations) => {
    const section: Record<string, string> = translations.StatisticsPage;
    renderWithTheme(
      <Provider store={createStore((state = {}) => state)}>
        <TranslatorProvider translations={translations}>
          <Page title="StatisticsPageTitle" />
        </TranslatorProvider>
      </Provider>
    );

    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' });
    const options = await screen.findAllByRole('option');

    expect(options.map((option) => option.textContent)).toEqual(
      reportNames.map((name) => section[name])
    );
    expect(screen.queryByText(/StatisticsPage\./)).not.toBeInTheDocument();
  });
});
