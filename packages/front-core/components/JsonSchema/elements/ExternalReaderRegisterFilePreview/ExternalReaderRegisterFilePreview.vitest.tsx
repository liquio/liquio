import React from 'react';
import { fireEvent, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { TranslatorProvider } from 'react-translate';
import { createStore } from 'redux';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
import downloadBase64Attach from 'helpers/downloadBase64Attach';
import ExternalReaderRegisterFilePreview from '.';

// The table of the premium theme, whatever theme the application has
vi.mock('theme', () => ({ default: { fileDataTableTypePremium: true } }));
vi.mock('helpers/configLoader', () => ({ getConfig: () => ({}) }));
vi.mock('store', () => ({ history: { push: vi.fn(), replace: vi.fn() } }));
vi.mock('application/actions/task', () => ({ getExternalReaderData: () => ({ type: 'read' }) }));
vi.mock('services/processList', () => ({
  default: {
    hasOrSet: async () => [{ name: 'report.pdf', base64: 'Y29udGVudA==', type: 'application/pdf' }]
  }
}));
vi.mock('helpers/downloadBase64Attach', () => ({ default: vi.fn() }));
vi.mock('components/JsonSchema', () => ({ SchemaForm: () => null }));
vi.mock('components/JsonSchema/components/ElementContainer', () => ({
  default: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
}));
const viewer = vi.hoisted(() => ({ props: {} as Record<string, unknown> }));
vi.mock('components/FileViewerDialog', () => ({
  default: (props: Record<string, unknown>) => {
    viewer.props = props;
    return null;
  }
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

beforeEach(() => {
  giveUpOnEndlessRedraw();
});

describe('ExternalReaderRegisterFilePreview', () => {
  it('shows both row buttons of a file and they work', async () => {
    renderInApp(
      <ExternalReaderRegisterFilePreview
        rootDocument={{ data: {} }}
        service="register"
        method="read"
      />
    );

    fireEvent.click(await screen.findByRole('button', { name: /DownloadFile/ }));
    expect(downloadBase64Attach).toHaveBeenCalledWith(
      { fileName: 'report.pdf' },
      expect.any(Blob)
    );

    fireEvent.click(screen.getByRole('button', { name: /ShowPreview/ }));
    expect(viewer.props).toMatchObject({
      open: true,
      fileName: 'report.pdf',
      extension: 'pdf'
    });
  });
});
