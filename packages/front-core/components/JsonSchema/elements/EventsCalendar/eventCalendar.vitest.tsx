import React from 'react';
import { render } from '@testing-library/react';
import { Provider } from 'react-redux';
import { TranslatorProvider } from 'react-translate';
import { createStore } from 'redux';
import { describe, expect, it, vi } from 'vitest';

import enGB from 'translation/en-GB';
import EventCalendar from './eventCalendar';

const state = vi.hoisted(() => ({
  language: null as string | null,
  calendar: {} as { locale?: string; locales?: { code: string }[] }
}));

vi.mock('actions/auth', () => ({ getQueryLangParam: () => state.language }));
vi.mock('helpers/configLoader', () => ({ getConfig: () => ({}) }));
vi.mock('@fullcalendar/react', () => ({
  default: (props: typeof state.calendar) => {
    state.calendar = props;
    return null;
  }
}));
vi.mock('@fullcalendar/daygrid', () => ({ default: {} }));
vi.mock('@fullcalendar/timegrid', () => ({ default: {} }));
vi.mock('@fullcalendar/interaction', () => ({ default: {} }));
vi.mock('@fullcalendar/core/locales/uk', () => ({ default: { code: 'uk' } }));
vi.mock('@fullcalendar/core/locales/de', () => ({ default: { code: 'de' } }));
vi.mock('@fullcalendar/core/locales/fr', () => ({ default: { code: 'fr' } }));
vi.mock('@fullcalendar/core/locales/nl', () => ({ default: { code: 'nl' } }));
vi.mock('application/actions/registry', () => ({ requestRegisterKeyRecords: vi.fn() }));
vi.mock('components/JsonSchema', () => ({ ChangeEvent: class {} }));
vi.mock('services/processList', () => ({ default: { hasOrSet: () => new Promise(() => undefined) } }));
vi.mock('components/JsonSchema/components/ElementContainer', () => ({
  default: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
}));

describe('EventCalendar language', () => {
  it.each([
    ['en', 'en'],
    ['uk', 'uk'],
    ['de', 'de'],
    ['fr', 'fr'],
    ['nl', 'nl'],
    ['es', 'en']
  ])('for %s gives the calendar %s', (language, expected) => {
    state.language = language;

    render(
      <Provider store={createStore(() => ({}))}>
        <TranslatorProvider translations={enGB as never}>
          <EventCalendar onChange={() => undefined} rootDocument={{ data: {} }} />
        </TranslatorProvider>
      </Provider>
    );

    expect(state.calendar.locale).toBe(expected);
    expect(state.calendar.locales?.map(({ code }) => code)).toEqual(['uk', 'de', 'fr', 'nl']);
  });
});
