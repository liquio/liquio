import React from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { TranslatorProvider } from 'react-translate';
import { createStore } from 'redux';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
import enGB from 'translation/en-GB';
import RegistryKeyTable from './RegistryKeyTable';
import RegistryHistoryTable from './RegistryHistoryTable';

vi.mock('helpers/configLoader', () => ({
  getConfig: () => ({ application: {} }),
  loadConfig: vi.fn()
}));
vi.mock('store', () => ({
  default: { getState: () => ({ auth: { info: {} } }), dispatch: vi.fn(), subscribe: vi.fn() },
  history: { push: vi.fn(), location: { search: '' } }
}));
// The tables get their rows and actions as props
vi.mock('services/dataTable/connect', () => ({
  default: () => (component: React.ComponentType) => component
}));
vi.mock('./RegistryModal', () => ({ default: () => <div data-testid="record" /> }));
vi.mock('./CreateNewRecordButton', () => ({ default: () => null }));
vi.mock('./ExportToExcelButton', () => ({ default: () => null }));
vi.mock('./RestoreRecordButton', () => ({ default: () => null }));
vi.mock('components/FilePreview', () => ({ default: () => <div data-testid="preview" /> }));

const Loose = (component: unknown) => component as React.ComponentType<Record<string, unknown>>;

const preview = enGB.FileDataTable.Preview;

const selectedKey = {
  id: 1,
  schema: {
    properties: {
      title: { type: 'string', description: 'Title' },
      scan: { control: 'file', description: 'Scan' }
    }
  }
};

// A history row holds the record, a row of the key table is the record
const rows = (scan: unknown, isHistory: boolean) => {
  const record = { id: 'r1', data: { title: 'First', scan } };
  return [isHistory ? { id: 'h1', data: record } : record];
};

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      status: 200,
      blob: async () => new Blob(['content'], { type: 'application/pdf' })
    })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const actions = Object.fromEntries(
  ['clearFilters', 'onFilterChange', 'load', 'setDefaultData', 'onRowsDelete'].map((name) => [
    name,
    () => Promise.resolve()
  ])
);

const renderTable = (Table: unknown, scan: unknown) => {
  const Component = Loose(Table);
  return renderWithTheme(
    <Provider store={createStore(() => ({ auth: { info: {} }, app: {} }))}>
      <TranslatorProvider translations={enGB as never}>
        <Component
          selectedKey={selectedKey}
          data={rows(scan, Table === RegistryHistoryTable)}
          actions={actions}
          filters={{}}
          page={0}
          rowsPerPage={10}
          count={1}
        />
      </TranslatorProvider>
    </Provider>
  );
};

const title = () => screen.getByRole('cell', { name: 'First' });
const row = () => title().closest('tr') as HTMLElement;
const fileButtons = () => screen.queryAllByRole('button', { name: preview });
const record = () => screen.queryByTestId('record');

// A browser turns Enter on a button into a click unless the key event was cancelled
const pressEnter = (element: HTMLElement) => {
  if (fireEvent.keyDown(element, { key: 'Enter' })) fireEvent.click(element);
};

const openViewer = async (press: (element: HTMLElement) => void) => {
  press(fileButtons()[0]);
  await screen.findByTestId('preview');
};

describe.each([
  ['RegistryKeyTable', RegistryKeyTable],
  ['RegistryHistoryTable', RegistryHistoryTable]
])('file column of %s', (_name, Table) => {
  it.each([
    ['one file', { url: 'https://files/a' }, 1],
    ['a list of files', [{ url: 'https://files/a' }, { url: 'https://files/b' }, {}], 2]
  ])('has one preview button per file with a url for %s', (_case, scan, count) => {
    renderTable(Table, scan);

    expect(fileButtons()).toHaveLength(count);
    expect(
      screen.queryByRole('button', { name: enGB.FileDataTable.DeleteFile })
    ).not.toBeInTheDocument();
  });

  it('shows an empty cell without a file', () => {
    renderTable(Table, undefined);

    expect(fileButtons()).toHaveLength(0);
    const headers = screen.getAllByRole('columnheader').map((header) => header.textContent);
    const cells = row().querySelectorAll('td');
    expect(cells[headers.findIndex((header) => header?.startsWith('Scan'))]).toBeEmptyDOMElement();
  });

  it.each([
    ['a click', (element: HTMLElement) => fireEvent.click(element)],
    ['Enter', pressEnter]
  ])('opens and closes the viewer with %s without opening the record', async (_case, press) => {
    renderTable(Table, { url: 'https://files/a' });

    await openViewer(press);
    expect(record()).not.toBeInTheDocument();

    press(screen.getByRole('button', { name: enGB.Elements.Close }));
    await waitFor(() => expect(screen.queryByTestId('preview')).not.toBeInTheDocument());
    expect(record()).not.toBeInTheDocument();
  });

  it('opens the record on a click elsewhere in the row', () => {
    renderTable(Table, { url: 'https://files/a' });

    fireEvent.click(title());

    expect(record()).toBeInTheDocument();
  });

  it('opens the record on Enter on the focused row', () => {
    renderTable(Table, { url: 'https://files/a' });

    row().focus();
    fireEvent.keyDown(row(), { key: 'Enter' });

    expect(record()).toBeInTheDocument();
  });
});
