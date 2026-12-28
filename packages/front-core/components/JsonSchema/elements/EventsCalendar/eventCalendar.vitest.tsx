import { fireEvent, screen, waitFor } from '@testing-library/react';
import moment from 'moment';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
import EventCalendar from './eventCalendar';

const { records, app } = vi.hoisted(() => ({
  records: { current: [] as unknown[] },
  app: { language: null as string | null }
}));

vi.mock('actions/auth', () => ({ getQueryLangParam: () => app.language }));
vi.mock('helpers/configLoader', () => ({ getConfig: () => ({}) }));
vi.mock('react-redux', () => ({ useDispatch: () => (action: unknown) => action }));
vi.mock('react-translate', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTranslate: () => (key: string) => key
}));
// The element only needs ChangeEvent from this barrel, which pulls in the whole form engine
vi.mock('components/JsonSchema', async () => ({
  ChangeEvent: (await import('../../ChangeEvent')).default
}));
vi.mock('application/actions/registry', () => ({
  requestRegisterKeyRecords: () => records.current
}));
vi.mock('services/processList', () => ({
  default: { hasOrSet: (_name: string, load: () => unknown) => load() }
}));
vi.mock('components/JsonSchema/components/ElementContainer', () => ({
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>
}));

const record = (id: string, date: string, organizer: string) => ({
  id,
  data: { date_release: date, organizer, address: `${organizer} street` }
});

const renderCalendar = (props: Record<string, unknown> = {}) => {
  const onChange = vi.fn();
  const view = renderWithTheme(
    <EventCalendar keyId={1} onChange={onChange} rootDocument={{ data: {} }} {...props} />
  );
  return { onChange, ...view };
};

describe('EventCalendar', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-03-10T12:00:00'));
    app.language = 'uk';
    records.current = [record('a', '18.03.2026', 'Alpha')];
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the Ukrainian month grid with loaded events', async () => {
    const { container } = renderCalendar();

    expect(await screen.findByText('Alpha')).toBeInTheDocument();
    expect(container.querySelector('.fc-dayGridMonth-view')).not.toBeNull();
    expect(container.querySelector('.fc-toolbar-title')?.textContent).toContain('березень');
    expect(screen.getByText('Alpha').closest('[data-date]')).toHaveAttribute(
      'data-date',
      '2026-03-18'
    );
  });

  // The title is formatted by Intl from the language code; the button text needs the locale bundle
  it.each([
    ['en', 'March 2026', 'today'],
    ['uk', 'березень', 'Сьогодні'],
    ['de', 'März 2026', 'Heute'],
    ['fr', 'mars 2026', "Aujourd'hui"],
    ['nl', 'maart 2026', 'Vandaag'],
    ['es', 'March 2026', 'today']
  ])('for the language %s shows the title %s', async (language, expectedTitle, todayText) => {
    app.language = language;
    const { container } = renderCalendar();

    await screen.findByText('Alpha');
    expect(container.querySelector('.fc-toolbar-title')?.textContent).toContain(expectedTitle);
    expect(container.querySelector('.fc-today-button')?.textContent).toBe(todayText);
  });

  it('switches between month, week and day views and moves between periods', async () => {
    const { container } = renderCalendar();
    await screen.findByText('Alpha');
    const click = (selector: string) =>
      fireEvent.click(container.querySelector(selector) as Element);
    const title = () => container.querySelector('.fc-toolbar-title')?.textContent;

    click('.fc-next-button');
    expect(title()).toContain('квітень');
    click('.fc-prev-button');
    expect(title()).toContain('березень');
    click('.fc-timeGridWeek-button');
    expect(container.querySelector('.fc-timeGridWeek-view')).not.toBeNull();
    click('.fc-timeGridDay-button');
    expect(container.querySelector('.fc-timeGridDay-view')).not.toBeNull();
    click('.fc-dayGridMonth-button');
    expect(container.querySelector('.fc-dayGridMonth-view')).not.toBeNull();
  });

  it('applies the additional filter', async () => {
    records.current = [record('a', '18.03.2026', 'Alpha'), record('b', '19.03.2026', 'Beta')];
    renderCalendar({ additionalFilter: '(record) => record.id !== "b"' });

    expect(await screen.findByText('Alpha')).toBeInTheDocument();
    expect(screen.queryByText('Beta')).not.toBeInTheDocument();
  });

  it('opens event details and reports the chosen event', async () => {
    const { onChange } = renderCalendar();

    fireEvent.click(await screen.findByText('Alpha'));
    expect(screen.getByRole('dialog')).toHaveTextContent('Alpha street');
    expect(screen.getByRole('dialog')).toHaveTextContent(
      moment('2026-03-18').format('DD MMMM YYYY')
    );
    // A future event is not "active" without a checkEventActive rule
    expect(screen.queryByRole('button', { name: 'Chose' })).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('lets an active event be chosen', async () => {
    const { onChange } = renderCalendar({ checkEventActive: '() => true' });

    fireEvent.click(await screen.findByText('Alpha'));
    fireEvent.click(screen.getByRole('button', { name: 'Chose' }));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].data.id).toBe('a');
  });

  it('marks the selected event and lets it be removed', async () => {
    const { onChange } = renderCalendar({
      value: { id: 'a' },
      checkEventActive: '() => true'
    });

    const title = await screen.findByText('Alpha');
    await waitFor(() => expect(screen.getByTestId('CheckIcon')).toBeInTheDocument());
    fireEvent.click(title);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    expect(onChange.mock.calls[0][0].data).toBeNull();
  });

  it('ignores clicks when read-only', async () => {
    renderCalendar({ readOnly: true });

    fireEvent.click(await screen.findByText('Alpha'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
