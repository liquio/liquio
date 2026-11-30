import React from 'react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import renderWithTheme from 'core/testHelpers/renderWithTheme';
import TwoFactorCode from 'core/components/TwoFactorCode';

const mocks = vi.hoisted(() => ({
  dispatch: vi.fn(),
  twoFactorType: undefined as string | undefined,
  generateTOTP: vi.fn(() => ({ type: 'GEN' })),
  enableTOTP: vi.fn(() => ({ type: 'ENABLE' })),
  disableTOTP: vi.fn(() => ({ type: 'DISABLE' })),
  requestUserInfo: vi.fn(() => ({ type: 'INFO' })),
}));

vi.mock('react-translate', () => ({ useTranslate: () => (key: string) => key }));
vi.mock('react-redux', () => ({
  useDispatch: () => mocks.dispatch,
  useSelector: (selector: (state: unknown) => unknown) =>
    selector({ auth: { info: { twoFactorType: mocks.twoFactorType } } }),
}));
vi.mock('actions/auth', () => ({
  generateTOTP: mocks.generateTOTP,
  enableTOTP: mocks.enableTOTP,
  disableTOTP: mocks.disableTOTP,
  requestUserInfo: mocks.requestUserInfo,
}));
vi.mock('components/JsonSchema/elements/StringElement', () => ({
  default: ({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) => (
    <input data-testid="code" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
  ),
}));

// jsdom has no canvas implementation; the default (canvas) renderer needs a drawing context.
const noop = () => undefined;
beforeAll(() => {
  vi.stubGlobal('Path2D', class {});
  HTMLCanvasElement.prototype.getContext = (() =>
    new Proxy({}, { get: (_t, prop) => (prop === 'canvas' ? undefined : noop), set: () => true })) as never;
});

const findQr = (container: HTMLElement) =>
  container.querySelector('[class*="-qr-"] canvas, [class*="-qr-"] svg') as HTMLElement | null;

const URI = 'otpauth://totp/Test?secret=ABCDEF&issuer=Liquio';

describe('TwoFactorCode', () => {
  beforeEach(() => {
    mocks.twoFactorType = undefined;
    mocks.dispatch.mockReset().mockImplementation(async (action: { type: string }) =>
      action?.type === 'GEN' ? { success: true, secret: 'ABCDEF', uri: URI } : { success: true }
    );
  });

  it('does not render a QR code initially', () => {
    const { container } = renderWithTheme(<TwoFactorCode />);
    expect(findQr(container)).toBeNull();
    expect(screen.queryByText('QRDescription')).toBeNull();
  });

  it('renders a 200px QR code and the secret after enabling 2FA', async () => {
    const { container } = renderWithTheme(<TwoFactorCode />);
    fireEvent.click(screen.getByRole('checkbox'));

    await screen.findByText('QRDescription');
    const qr = findQr(container) as HTMLElement;
    expect(qr).not.toBeNull();
    expect(qr.style.width || qr.getAttribute('width')).toMatch(/^200(px)?$/);
    expect(screen.getByText(/ABCDEF/)).toBeTruthy();
  });

  it('does not render a QR code when generation fails', async () => {
    mocks.dispatch.mockImplementation(async () => ({ success: false }));
    const { container } = renderWithTheme(<TwoFactorCode />);
    fireEvent.click(screen.getByRole('checkbox'));

    await waitFor(() => expect(mocks.dispatch).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('QRDescription')).toBeNull();
    expect(findQr(container)).toBeNull();
  });

  it('copies the secret to the clipboard from the copy button', async () => {
    const writeText = vi.fn();
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderWithTheme(<TwoFactorCode />);
    fireEvent.click(screen.getByRole('checkbox'));
    await screen.findByText('QRDescription');

    fireEvent.click(screen.getByLabelText('CopyKey'));
    expect(writeText).toHaveBeenCalledWith('ABCDEF');
  });

  it('hides the QR code after the code is confirmed', async () => {
    const { container } = renderWithTheme(<TwoFactorCode />);
    fireEvent.click(screen.getByRole('checkbox'));
    await screen.findByText('QRDescription');
    expect(findQr(container)).not.toBeNull();

    fireEvent.change(screen.getByTestId('code'), { target: { value: '123456' } });
    fireEvent.click(screen.getByText('Enable'));

    await waitFor(() => expect(screen.queryByText('QRDescription')).toBeNull());
    expect(findQr(container)).toBeNull();
    expect(mocks.enableTOTP).toHaveBeenCalledWith('ABCDEF', '123456');
  });
});
