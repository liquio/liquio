import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render as rtlRender, screen, fireEvent, waitFor } from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { ThemeProvider as StylesThemeProvider } from '@mui/styles';
import PdfBlock from 'core/components/JsonSchema/elements/PdfBlock';
import { fonts, pdfClasses } from 'core/components/JsonSchema/elements/PdfBlock/settings';

type Any = Record<string, unknown>;
type Kids = { children?: React.ReactNode } & Any;

const mocks = vi.hoisted(() => ({
  usePDF: vi.fn(),
  update: vi.fn(),
  register: vi.fn(),
  printJS: vi.fn(),
  pdfDocument: vi.fn(),
}));

vi.mock('@react-pdf/renderer', () => ({
  Document: ({ children }: Kids) => <div data-testid="document">{children}</div>,
  Page: ({ children, ...props }: Kids) => (
    <div
      data-testid="page"
      data-size={props.size}
      data-orientation={props.orientation}
    >
      {children}
    </div>
  ),
  Font: { register: mocks.register },
  StyleSheet: { create: (s: Any) => s },
  usePDF: mocks.usePDF,
}));

vi.mock('react-pdf-html', () => ({
  default: ({ children }: Kids) => <div data-testid="html">{children}</div>,
}));

vi.mock('print-js', () => ({ default: mocks.printJS }));

vi.mock('components/FilePreview/components/PdfDocument', () => ({
  default: (props: Any & { customToolbar?: React.ReactNode }) => {
    mocks.pdfDocument(props);
    return <div data-testid="pdf-document">{props.customToolbar}</div>;
  },
}));

const theme = createTheme();
const render = (ui: React.ReactElement) =>
  rtlRender(
    <ThemeProvider theme={theme}>
      <StylesThemeProvider theme={theme}>{ui}</StylesThemeProvider>
    </ThemeProvider>,
  );

const makeActions = () => ({
  uploadDocumentAttach: vi.fn().mockResolvedValue({ id: 'file' }),
  loadTaskAction: vi.fn().mockResolvedValue(undefined),
  setBusy: vi.fn(),
  handleDeleteFile: vi.fn().mockResolvedValue(undefined),
});

const renderBlock = (props: Any = {}) => {
  const actions = makeActions();
  const onChange = vi.fn();
  const result = render(
    <PdfBlock
      pdfBlock="<p>Hello</p>"
      rootDocument={{ data: {} }}
      stepName="step"
      path={['pdf']}
      pdfName="'report'"
      showPdf
      actions={actions}
      onChange={onChange}
      {...props}
    />,
  );
  return { ...result, actions, onChange };
};

describe('PdfBlock', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.usePDF.mockReturnValue([
      { url: 'blob:pdf-url', loading: false, blob: null },
      mocks.update,
    ]);
  });

  it('wires usePDF with a Document and calls update on mount', () => {
    renderBlock();
    expect(mocks.usePDF).toHaveBeenCalled();
    expect(mocks.usePDF.mock.calls[0][0]).toHaveProperty('document');
    expect(mocks.update).toHaveBeenCalledTimes(1);
  });

  it('registers fonts from settings', () => {
    renderBlock();
    fonts.forEach((font) => expect(mocks.register).toHaveBeenCalledWith(font));
  });

  it('exposes Roboto font and body style in settings', () => {
    expect(fonts[0].family).toBe('Roboto');
    expect(pdfClasses.body.fontFamily).toBe('Roboto');
  });

  it('renders the generated document as A4 portrait by default', () => {
    renderBlock();
    const document = mocks.usePDF.mock.calls[0][0].document;
    const { container } = render(document);
    const page = container.querySelector('[data-testid="page"]');
    expect(page?.getAttribute('data-size')).toBe('A4');
    expect(page?.getAttribute('data-orientation')).toBe('portrait');
    expect(container.querySelector('[data-testid="html"]')?.textContent).toBe('<p>Hello</p>');
  });

  it('uses landscape orientation when requested', () => {
    renderBlock({ landscape: true });
    const { container } = render(mocks.usePDF.mock.calls[0][0].document);
    expect(container.querySelector('[data-testid="page"]')?.getAttribute('data-orientation')).toBe('landscape');
  });

  it('compiles the template with params from the root document', () => {
    renderBlock({
      pdfBlock: '<p>{{name}}</p>',
      params: { name: 'user.name' },
      rootDocument: { data: { user: { name: 'Alice' } } },
    });
    const { container } = render(mocks.usePDF.mock.calls[0][0].document);
    expect(container.querySelector('[data-testid="html"]')?.textContent).toBe('<p>Alice</p>');
  });

  it('renders the PDF preview when showPdf and url is ready', () => {
    renderBlock();
    expect(screen.getByTestId('pdf-document')).toBeTruthy();
    expect(mocks.pdfDocument.mock.calls[0][0]).toMatchObject({
      file: 'blob:pdf-url',
      isPdfBlock: true,
    });
  });

  it('renders nothing in the preview while loading', () => {
    mocks.usePDF.mockReturnValue([{ url: null, loading: true, blob: null }, mocks.update]);
    renderBlock();
    expect(screen.queryByTestId('pdf-document')).toBeNull();
  });

  it('renders only a download button when showPdf is false', () => {
    renderBlock({ showPdf: false });
    expect(screen.queryByTestId('pdf-document')).toBeNull();
    expect(screen.getByText('PdfBlock.Download')).toBeTruthy();
  });

  it('uses evaluated buttonText for the download button', () => {
    renderBlock({ showPdf: false, buttonText: "'Get file'" });
    expect(screen.getByText('Get file')).toBeTruthy();
  });

  it('downloads the pdf with the evaluated name', () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const created: HTMLAnchorElement[] = [];
    const orig = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string, o?: ElementCreationOptions) => {
      const el = orig(tag, o);
      if (tag === 'a') created.push(el as HTMLAnchorElement);
      return el;
    });
    renderBlock({ showPdf: false });
    fireEvent.click(screen.getByText('PdfBlock.Download'));
    expect(click).toHaveBeenCalled();
    expect(created[0].download).toBe('report');
    expect(created[0].href).toContain('blob:pdf-url');
    vi.restoreAllMocks();
  });

  it('prints the pdf url from the toolbar', () => {
    renderBlock();
    fireEvent.click(screen.getByText('PdfBlock.Print'));
    expect(mocks.printJS).toHaveBeenCalledWith('blob:pdf-url');
  });

  it('uploads the generated blob and notifies onChange', async () => {
    const blob = new Blob(['x']);
    mocks.usePDF.mockReturnValue([{ url: 'blob:pdf-url', loading: false, blob }, mocks.update]);
    const { actions, onChange } = renderBlock();
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(actions.handleDeleteFile).not.toHaveBeenCalled();
    expect(actions.uploadDocumentAttach).toHaveBeenCalledWith(
      blob,
      undefined,
      'step.pdf',
      {},
      'report.pdf',
    );
    expect(actions.loadTaskAction).toHaveBeenCalled();
    expect(actions.setBusy).toHaveBeenNthCalledWith(1, true);
    expect(actions.setBusy).toHaveBeenLastCalledWith(false);
  });

  it('deletes the previous file before uploading', async () => {
    const blob = new Blob(['x']);
    mocks.usePDF.mockReturnValue([{ url: 'blob:pdf-url', loading: false, blob }, mocks.update]);
    const prev = { id: 'old' };
    const { actions } = renderBlock({ rootDocument: { data: { step: { pdf: prev } } } });
    await waitFor(() => expect(actions.uploadDocumentAttach).toHaveBeenCalled());
    expect(actions.handleDeleteFile).toHaveBeenCalledWith(prev);
  });

  it('does not call onChange when upload fails', async () => {
    const blob = new Blob(['x']);
    mocks.usePDF.mockReturnValue([{ url: 'blob:pdf-url', loading: false, blob }, mocks.update]);
    const actions = makeActions();
    actions.uploadDocumentAttach.mockResolvedValue(new Error('fail'));
    const onChange = vi.fn();
    render(
      <PdfBlock
        pdfBlock="<p>Hello</p>"
        rootDocument={{ data: {} }}
        stepName="step"
        path={['pdf']}
        pdfName="'report'"
        showPdf
        actions={actions}
        onChange={onChange}
      />,
    );
    await waitFor(() => expect(actions.setBusy).toHaveBeenLastCalledWith(false));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('does not upload while the pdf is loading', () => {
    mocks.usePDF.mockReturnValue([{ url: null, loading: true, blob: new Blob(['x']) }, mocks.update]);
    const { actions } = renderBlock();
    expect(actions.uploadDocumentAttach).not.toHaveBeenCalled();
  });
});
