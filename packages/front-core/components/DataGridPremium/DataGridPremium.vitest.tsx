import React from 'react';
import { fireEvent, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { TranslatorProvider } from 'react-translate';
import { createStore } from 'redux';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
import DataGridRaw from 'components/DataGridPremium';
import ActionsCellItem from './components/ActionsCellItem';

vi.mock('helpers/configLoader', () => ({ getConfig: () => ({}) }));
vi.mock('store', () => ({ history: { push: vi.fn(), replace: vi.fn() } }));

// The table's props type asks for more than these cases pass, so they go in untyped
const DataGrid = DataGridRaw as unknown as React.ComponentType<Record<string, unknown>>;

const store = createStore(() => ({ app: {} }));

const Providers = ({ children }: { children: React.ReactNode }) => (
  <Provider store={store}>
    <TranslatorProvider translations={{ locale: 'en' }}>{children}</TranslatorProvider>
  </Provider>
);

const renderInApp = (ui: React.ReactElement) => renderWithTheme(<Providers>{ui}</Providers>);

const rows = [{ id: 1, name: 'Jane Doe', city: 'Springfield' }];
const columns = [
  { field: 'name', headerName: 'Name' },
  { field: 'city', headerName: 'City' }
];
const columnsWithButton = [
  ...columns,
  { field: 'actions', renderCell: () => <ActionsCellItem icon={<span />} label="Delete" /> }
];

// An endless redraw would hang the runner. Each turn of it reads the stored columns, so reading
// gives up after a while.
const giveUpOnEndlessRedraw = () => {
  const read = Storage.prototype.getItem;
  let reads = 0;
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key: string) {
    reads += 1;
    if (reads > 300) throw new Error('the table keeps redrawing');
    return read.call(this, key);
  });
};

// jsdom presses nothing on Enter. As a browser does, this clicks a focused button, unless the
// default action of the key was prevented.
const pressEnter = (element: HTMLElement) => {
  element.focus();
  expect(element).toHaveFocus();
  const notPrevented = fireEvent.keyDown(element, { key: 'Enter' });
  if (notPrevented && element instanceof HTMLButtonElement) fireEvent.click(element);
};

beforeEach(() => {
  localStorage.clear();
  giveUpOnEndlessRedraw();
});

describe('DataGridPremium', () => {
  it('shows a row with a row button', () => {
    renderInApp(<DataGrid rows={rows} columns={columnsWithButton} />);

    expect(screen.getByText('Jane Doe')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
  });

  it('stops drawing once shown when no column visibility model is given', async () => {
    let renders = 0;
    // An endless redraw would hang the runner, so the cell gives up instead
    const renderCell = () => {
      renders += 1;
      if (renders > 300) throw new Error('the table keeps redrawing');
      return 'cell';
    };
    renderInApp(<DataGrid rows={rows} columns={[{ field: 'name', renderCell }]} />);

    await new Promise((resolve) => setTimeout(resolve, 100));
    const settled = renders;
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(renders).toBe(settled);
    expect(screen.getByText('cell')).toBeInTheDocument();
  });

  it('follows a new column visibility model from the parent', () => {
    const Parent = () => {
      const [model, setModel] = React.useState<Record<string, boolean>>();
      return (
        <>
          <button type="button" onClick={() => setModel({ city: false })}>
            Hide city
          </button>
          <button type="button" onClick={() => setModel({ city: true })}>
            Show city
          </button>
          <DataGrid rows={rows} columns={columns} columnVisibilityModel={model} />
        </>
      );
    };
    renderInApp(<Parent />);
    expect(screen.getByText('Springfield')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Hide city' }));
    expect(screen.queryByText('Springfield')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Show city' }));
    expect(screen.getByText('Springfield')).toBeInTheDocument();
  });

  it('keeps a column hidden by the user after the table is opened again', () => {
    const first = renderInApp(<DataGrid rows={rows} columns={columns} />);

    fireEvent.click(screen.getByRole('button', { name: /columns/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'City' }));
    expect(screen.queryByText('Springfield')).not.toBeInTheDocument();
    first.unmount();

    renderInApp(<DataGrid rows={rows} columns={columns} />);

    expect(screen.getByText('Jane Doe')).toBeInTheDocument();
    expect(screen.queryByText('Springfield')).not.toBeInTheDocument();
  });

  describe.each([
    ['a clickable row', undefined],
    ['a row that is not clickable', { isRowClickable: () => false }]
  ])('Enter on a row button of %s', (_, actions) => {
    it('presses the button and does not open the row', () => {
      const onRowClick = vi.fn();
      const onDelete = vi.fn();
      const renderCell = () => (
        <ActionsCellItem
          icon={<span />}
          label="Delete"
          onClick={(event) => {
            event.stopPropagation();
            onDelete();
          }}
        />
      );
      renderInApp(
        <DataGrid
          rows={rows}
          columns={[...columns, { field: 'actions', renderCell }]}
          onRowClick={onRowClick}
          actions={actions}
        />
      );

      pressEnter(screen.getByRole('button', { name: 'Delete' }));

      expect(onDelete).toHaveBeenCalledTimes(1);
      expect(onRowClick).not.toHaveBeenCalled();
    });
  });

  it('opens a row once with Enter on the focused row', () => {
    const onRowClick = vi.fn();
    renderInApp(<DataGrid rows={rows} columns={columns} onRowClick={onRowClick} />);

    pressEnter(screen.getByText('Jane Doe').closest('tr') as HTMLElement);

    expect(onRowClick).toHaveBeenCalledTimes(1);
    expect(onRowClick).toHaveBeenCalledWith({ id: 1, row: rows[0] }, expect.anything());
  });

  it('does not open a row that is not clickable with Enter', () => {
    const onRowClick = vi.fn();
    renderInApp(
      <DataGrid
        rows={rows}
        columns={columns}
        onRowClick={onRowClick}
        actions={{ isRowClickable: () => false }}
      />
    );

    pressEnter(screen.getByText('Jane Doe').closest('tr') as HTMLElement);

    expect(onRowClick).not.toHaveBeenCalled();
  });
});
