import { fireEvent, screen, waitFor } from '@testing-library/react';
import { TranslatorProvider } from 'react-translate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
import enGB from 'core/translation/en-GB';
import ukUA from 'core/translation/uk-UA';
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

const renderPreview = () =>
  renderWithTheme(
    <DirectPreview url="(data) => `https://files/${data.id}`" text="Open" rootDocument={{ data: { id: '42' } }} />
  );

describe('JsonSchema DirectPreview', () => {
  beforeEach(() => {
    viewerProps.last = null;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens the viewer with the extension derived from the response mime type', async () => {
    const fetchMock = mockFetchBlob('image/png');
    vi.stubGlobal('fetch', fetchMock);
    renderPreview();

    fireEvent.click(screen.getByText('Open'));

    await waitFor(() => expect(viewerProps.last).toMatchObject({ open: true, extension: 'png' }));
    expect(fetchMock).toHaveBeenCalledWith('https://files/42');
  });

  it('passes the base64 content to the viewer for spreadsheets', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetchBlob('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    );
    renderPreview();

    fireEvent.click(screen.getByText('Open'));

    await waitFor(() => expect(viewerProps.last).toMatchObject({ open: true, extension: 'xlsx' }));
    expect(String(viewerProps.last?.file)).toMatch(/^data:application\/vnd\.openxmlformats/);
  });

  it('keeps the viewer closed when the mime type is unknown', async () => {
    const fetchMock = mockFetchBlob('application/x-unknown-liquio');
    vi.stubGlobal('fetch', fetchMock);
    renderPreview();

    fireEvent.click(screen.getByText('Open'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await waitFor(() => expect(viewerProps.last).toMatchObject({ extension: false, open: false }));
  });
});

describe('JsonSchema DirectPreview blue icon', () => {
  it.each([
    ['English', enGB, 'View enforcement document'],
    ['Ukrainian', ukUA, 'Переглянути виконавчий документ']
  ])('has an alternative text in %s', (_language, texts, alt) => {
    renderWithTheme(
      <TranslatorProvider translations={texts as never}>
        <DirectPreview url="'/file'" rootDocument={{ data: {} }} blueColor={true} />
      </TranslatorProvider>
    );

    expect(screen.getByRole('img', { name: alt })).toBeInTheDocument();
  });
});
