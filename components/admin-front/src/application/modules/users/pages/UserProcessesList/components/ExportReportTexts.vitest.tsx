import React from 'react';
import { TranslatorProvider } from 'react-translate';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import renderWithTheme from 'core/testHelpers/renderWithTheme';
import enGB from 'core/translation/en-GB';
import ukUA from 'application/translation/uk-UA';
import template from '../variables/report_template.htm?raw';
import ExportReport from './ExportReport';

const { print } = vi.hoisted(() => ({ print: vi.fn() }));

vi.mock('hooks/withAuthorization', () => ({ default: (Component: unknown) => Component }));
vi.mock('html-to-printer', () => ({ print }));
vi.mock('core/helpers/configLoader', () => ({ getConfig: () => ({ application: { environment: 'test' } }), loadConfig: async () => ({}) }));

const columns = ['type', 'createdAt', 'userName', 'userId', 'documentId', 'ip'].map((id) => ({ id }));

const exportReport = async (language: 'en' | 'uk', userName = 'John Doe') => {
  document.documentElement.lang = language;
  renderWithTheme(
    <TranslatorProvider translations={language === 'en' ? enGB : ukUA}>
      <ExportReport
        actions={{ loadAllDataRequests: () => [async () => ({ createdAt: '2024-01-01T00:00:00Z', ip: [] })] }}
        filters={{ userName }}
        count={1}
        columns={columns}
        hiddenColumns={[]}
        userInfo={{ name: 'John Doe' }}
      />
    </TranslatorProvider>
  );
  fireEvent.click(screen.getByRole('button'));
  await waitFor(() => expect(print).toHaveBeenCalled());
  return print.mock.calls[0][0] as string;
};

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

const visibleText = (html: string) => (parse(html).body.textContent || '').replace(/\s+/g, ' ');

describe('exported user activity report', () => {
  beforeEach(() => {
    print.mockReset();
    vi.stubGlobal('fetch', vi.fn(async () => ({ text: async () => template })));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is in English, with every column title', async () => {
    const html = await exportReport('en');

    // the template's own comments are not report text
    expect(html.replace(/<!--[\s\S]*?-->/g, '')).not.toMatch(/\p{Script=Cyrillic}/u);
    expect(html).toContain('<body lang="en">');
    expect(html).not.toContain('uk-UA');
    expect(html).toContain('{{page}} of {{pages}}');
    for (const title of ['User activity log', 'USER ACTIVITY LOG', 'Date:', 'Filters:', 'Number of records: 1']) {
      expect(visibleText(html)).toContain(title);
    }
    const header = parse(html).querySelectorAll('table')[1].querySelector('tr') as HTMLTableRowElement;
    expect(Array.from(header.cells, (cell) => cell.textContent?.trim())).toEqual([
      'Action',
      'Date and time',
      'User name',
      'User ID',
      'Identifier',
      'IP address'
    ]);
  });

  it('keeps the Ukrainian texts', async () => {
    const html = await exportReport('uk');
    const text = visibleText(html);

    expect(html).toContain('<body lang="uk">');
    expect(html).toContain('{{page}} з {{pages}}');
    for (const expected of [
      'Журнал дій користувачів',
      'ЖУРНАЛ ДІЙ КОРИСТУВАЧІВ',
      'дата:',
      'Параметри відбору:',
      'Дія:',
      'Ідентифікатор:',
      'ID користувача:',
      'IP-адреса:',
      'ПІБ користувача:',
      'Кількість записів: 1',
      'Дата та час дії'
    ]) {
      expect(text).toContain(expected);
    }
  });

  it('escapes a user name', async () => {
    const html = await exportReport('en', 'A <b>& B');

    expect(html).toContain('A &lt;b&gt;&amp; B');
    expect(html).not.toContain('<b>& B');
  });
});
