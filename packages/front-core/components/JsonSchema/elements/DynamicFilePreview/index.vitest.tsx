import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
import DynamicFilePreview from './index';

const viewerProps = vi.hoisted(() => ({ last: null as null | Record<string, unknown> }));

vi.mock('components/FileViewerDialog', () => ({
  default: (props: Record<string, unknown>) => {
    viewerProps.last = props;
    return null;
  }
}));

vi.mock('components/JsonSchema/components/ElementContainer', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>
}));

const renderPreview = (files: unknown[]) =>
  renderWithTheme(
    <DynamicFilePreview
      rootDocument={{ data: { files } }}
      dataPath="files"
      steps={[]}
      activeStep={0}
    />
  );

describe('DynamicFilePreview', () => {
  it('opens the viewer with the file extension derived from its mime type', () => {
    renderPreview([{ name: 'report.pdf', url: 'https://files/report', type: 'application/pdf' }]);

    fireEvent.click(screen.getByRole('button', { name: 'WorkflowPage.ShowPreview' }));

    expect(viewerProps.last).toMatchObject({
      open: true,
      file: 'https://files/report',
      fileName: 'report.pdf',
      extension: 'pdf'
    });
  });

  it('maps image mime types to their extension', () => {
    renderPreview([{ name: 'photo', url: 'https://files/photo', type: 'image/png' }]);

    fireEvent.click(screen.getByRole('button', { name: 'WorkflowPage.ShowPreview' }));

    expect(viewerProps.last).toMatchObject({ extension: 'png' });
  });

  it('passes a falsy extension for an unknown or missing mime type', () => {
    renderPreview([
      { name: 'a', url: 'https://files/a', type: 'application/x-unknown-liquio' },
      { name: 'b', url: 'https://files/b' }
    ]);

    const [first, second] = screen.getAllByRole('button', { name: 'WorkflowPage.ShowPreview' });

    fireEvent.click(first);
    expect(viewerProps.last?.extension).toBe(false);

    fireEvent.click(second);
    expect(viewerProps.last?.extension).toBe(false);
  });
});
