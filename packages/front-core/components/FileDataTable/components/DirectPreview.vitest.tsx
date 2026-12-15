import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
import DirectPreview from './DirectPreview';

const viewerProps = vi.hoisted(() => ({ last: null as null | Record<string, unknown> }));

vi.mock('components/FileViewerDialog', () => ({
  default: (props: Record<string, unknown>) => {
    viewerProps.last = props;
    return null;
  }
}));

const mockFetchBlob = (type: string) =>
  vi.fn().mockResolvedValue({ status: 200, blob: async () => new Blob(['content'], { type }) });

describe('FileDataTable DirectPreview', () => {
  beforeEach(() => {
    viewerProps.last = null;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens the viewer with the extension derived from the response mime type', async () => {
    vi.stubGlobal('fetch', mockFetchBlob('application/pdf'));
    renderWithTheme(<DirectPreview url="https://files/report" />);

    fireEvent.click(screen.getByRole('button'));

    await waitFor(() =>
      expect(viewerProps.last).toMatchObject({
        open: true,
        extension: 'pdf',
        file: 'https://files/report',
        fileName: 'https://files/report'
      })
    );
  });

  it('passes the base64 content to the viewer for spreadsheets', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetchBlob('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    );
    renderWithTheme(<DirectPreview url="https://files/table" />);

    fireEvent.click(screen.getByRole('button'));

    await waitFor(() => expect(viewerProps.last).toMatchObject({ open: true, extension: 'xlsx' }));
    expect(String(viewerProps.last?.file)).toMatch(/^data:application\/vnd\.openxmlformats/);
  });

  it('keeps the viewer closed when the mime type is unknown', async () => {
    const fetchMock = mockFetchBlob('application/x-unknown-liquio');
    vi.stubGlobal('fetch', fetchMock);
    renderWithTheme(<DirectPreview url="https://files/blob" />);

    fireEvent.click(screen.getByRole('button'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await waitFor(() => expect(viewerProps.last).toMatchObject({ extension: false, open: false }));
  });

  it('keeps the viewer closed when the download fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status: 404 }));
    renderWithTheme(<DirectPreview url="https://files/missing" />);

    fireEvent.click(screen.getByRole('button'));

    await waitFor(() => expect(viewerProps.last).toMatchObject({ open: false }));
  });
});
