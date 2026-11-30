import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import renderWithTheme from 'core/testHelpers/renderWithTheme';

const mocks = vi.hoisted(() => ({ dispatch: vi.fn() }));

vi.mock('react-translate', () => ({ useTranslate: () => (key: string) => key }));
vi.mock('react-redux', () => ({
  useDispatch: () => mocks.dispatch,
  useSelector: (selector: (state: unknown) => unknown) => selector({ files: { list: {} } }),
}));
vi.mock('application/actions/task', () => ({
  externalReaderCheckData: () => ({ type: 'CHECK' }),
  loadTaskDocument: () => ({ type: 'LOAD_DOC' }),
  loadTask: () => ({ type: 'LOAD_TASK' }),
}));
vi.mock('components/JsonSchema/components/ElementContainer', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('modules/tasks/pages/Task/screens/EditScreen/components/ExtReaderMessages', () => ({
  default: () => <div />,
}));
vi.mock('components/FileDataTable', () => ({ default: () => <div /> }));

const DEEPLINK = 'https://diia.example/share/abc';

// These components import a cabinet-only module (task EditScreen), which admin-front does not
// have, so they can only be loaded when running under cabinet-front.
type Loaded = React.ComponentType<Record<string, unknown>> | null;
const loadOrNull = async (load: () => Promise<{ default: unknown }>): Promise<Loaded> => {
  try {
    return (await load()).default as Loaded;
  } catch {
    return null;
  }
};
const DocumentSharing = await loadOrNull(() => import('core/components/JsonSchema/elements/DocumentSharing'));
const DocumentSharingV2 = await loadOrNull(() => import('core/components/JsonSchema/elements/DocumentSharingV2'));

const variants = [
  ['DocumentSharing', DocumentSharing],
  ['DocumentSharingV2', DocumentSharingV2],
] as const;

const findQr = (container: HTMLElement) => container.querySelector('svg[class*="qrCode"]') as SVGElement | null;

describe.each(variants)('%s', (_name, Component) => {
  if (!Component) {
    it.skip('is only available in cabinet-front', () => undefined);
    return;
  }

  const renderComponent = () =>
    renderWithTheme(
      <Component
        actions={{}}
        linkReader="reader"
        reader={{ service: 'svc', method: 'get', path: 'result' }}
        task={{ id: 't1', documentId: 'd1', document: { data: {} } }}
      />
    );

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mocks.dispatch.mockReset().mockImplementation(async (action: { type: string }) => {
      if (action?.type === 'CHECK') return { data: { result: { deeplink: DEEPLINK } } };
      return { attachments: [] };
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows no QR code before sharing is started', async () => {
    const { container } = renderComponent();
    await act(async () => {});
    expect(screen.getByText('DiiaShare')).toBeTruthy();
    expect(findQr(container)).toBeNull();
  });

  it('renders an svg QR code after the deeplink is fetched and opens it on click', async () => {
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    const { container } = renderComponent();
    await act(async () => {});

    fireEvent.click(screen.getByText('DiiaShare'));
    await act(async () => {});

    expect(screen.getByText('ScanQR')).toBeTruthy();
    const qr = findQr(container) as SVGElement;
    expect(qr).not.toBeNull();

    fireEvent.click(qr);
    expect(open).toHaveBeenCalledWith(DEEPLINK, '_blank');
  });

  it('keeps showing no QR code when the reader returns an error', async () => {
    mocks.dispatch.mockImplementation(async (action: { type: string }) =>
      action?.type === 'CHECK' ? new Error('boom') : { attachments: [] }
    );
    const { container } = renderComponent();
    await act(async () => {});

    fireEvent.click(screen.getByText('DiiaShare'));
    await act(async () => {});

    expect(screen.getByText('DiiaShare')).toBeTruthy();
    expect(findQr(container)).toBeNull();
  });

  it('replaces the QR code with an expired state when the timer runs out', async () => {
    const { container } = renderComponent();
    await act(async () => {});
    fireEvent.click(screen.getByText('DiiaShare'));
    await act(async () => {});
    expect(screen.getByText('ScanQR')).toBeTruthy();

    // The countdown re-arms a 1s setTimeout after each render, so the clock
    // must advance one tick per act().
    for (let i = 0; i < 181; i += 1) {
      await act(async () => {
        vi.advanceTimersByTime(1000);
      });
    }

    expect(screen.getByText('TimerFinished')).toBeTruthy();
    expect(screen.queryByText('ScanQR')).toBeNull();
    expect(findQr(container)).toBeNull();
  }, 20_000);
});
