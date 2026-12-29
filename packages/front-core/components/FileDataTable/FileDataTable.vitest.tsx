import React from 'react';
import { fireEvent, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { TranslatorProvider } from 'react-translate';
import { createStore } from 'redux';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
import FileDataTable from 'components/FileDataTable';
import dataTableSettings from './dataTableSettings';

// The file table of the premium theme, whatever theme the application has
vi.mock('theme', () => ({ default: { fileDataTableTypePremium: true } }));
vi.mock('helpers/configLoader', () => ({ getConfig: () => ({}) }));
// The admin panel's imports reach a module that reads the browser's name when it loads
vi.mock('detect-browser', () => ({ detect: () => ({ name: 'chrome' }) }));
vi.mock('store', () => ({ history: { push: vi.fn(), replace: vi.fn() } }));
vi.mock('actions/files', () => ({
  clearDocumentAttaches: vi.fn(),
  requestWorkflowProcessAttachP7S: vi.fn()
}));

const store = createStore(() => ({ app: {} }));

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

const Providers = ({ children }: { children: React.ReactNode }) => (
  <Provider store={store}>
    <TranslatorProvider translations={{ locale: 'en' }}>{children}</TranslatorProvider>
  </Provider>
);

const renderInApp = (ui: React.ReactElement) => renderWithTheme(<Providers>{ui}</Providers>);

const file = {
  id: 'file-1',
  name: 'report.pdf',
  size: 2048,
  signature: { signer: { commonName: 'Jane Doe' }, issuer: {} }
};

const t = (key: string) => key;

beforeEach(() => {
  giveUpOnEndlessRedraw();
  // jsdom has no canvas; the file name measures its text with one
  // (the cast stands for the rest of the 2D context, which the file name doesn't use)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    measureText: () => ({ width: 0 })
  } as never);
});

describe('FileDataTable as a table', () => {
  it('shows the file with its row buttons and deletes it', () => {
    const handleDeleteFile = vi.fn();
    renderInApp(
      <FileDataTable
        data={[file]}
        actions={{ handleDeleteFile, handleDownloadFile: vi.fn() }}
      />
    );

    expect(screen.getByRole('table')).toHaveTextContent('report');
    expect(screen.getByRole('button', { name: /ShowPreview/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Download$/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Signature/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /DeleteFile/ }));
    fireEvent.click(screen.getByRole('button', { name: /Accept/ }));

    expect(handleDeleteFile).toHaveBeenCalledWith(expect.objectContaining({ id: 'file-1' }));
  });

  it('gives a table with its own row actions buttons that need no table around them', () => {
    const handleDeleteFile = vi.fn();
    const { columns } = dataTableSettings({ t, actions: { handleDeleteFile } });
    const getActions = columns[columns.length - 1].getActions as (params: {
      row: typeof file;
    }) => React.ReactElement[];

    renderInApp(<>{getActions({ row: file })}</>);

    expect(screen.getByRole('button', { name: /ShowPreview/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Signature/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /DeleteFile/ }));
    fireEvent.click(screen.getByRole('button', { name: /Accept/ }));

    expect(handleDeleteFile).toHaveBeenCalledWith(file);
  });
});
