import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import renderWithTheme from 'core/testHelpers/renderWithTheme';
import StripeKYC from 'core/components/JsonSchema/elements/StripeKYC';

const mocks = vi.hoisted(() => ({ dispatch: vi.fn() }));

vi.mock('react-translate', () => ({ useTranslate: () => (key: string) => key }));
vi.mock('react-redux', () => ({ useDispatch: () => mocks.dispatch }));
vi.mock('actions/stripe', () => ({
  getStripe: () => ({ type: 'GET' }),
  putStripe: () => ({ type: 'PUT' }),
}));
vi.mock('components/JsonSchema/components/ElementContainer', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('components/Disclaimer', () => ({ default: () => <div /> }));

const findQr = (container: HTMLElement) => container.querySelector('svg[class*="qrCode"]') as SVGElement | null;

describe('StripeKYC', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mocks.dispatch.mockReset().mockImplementation(async (action: { type: string }) =>
      action?.type === 'GET' ? { redirectUrl: 'https://stripe.example/verify/1', id: 'vs_1' } : { data: {} }
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // The component stays in its loading state until the first status poll completes.
  const renderComponent = async () => {
    const result = renderWithTheme(<StripeKYC onChange={vi.fn()} value={{}} actions={{}} />);
    await act(async () => {});
    for (let i = 0; i < 5; i += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
    }
    return result;
  };

  it('shows the link tab by default without a QR code', async () => {
    const { container } = await renderComponent();
    expect(screen.getByText('https://stripe.example/verify/1')).toBeTruthy();
    expect(findQr(container)).toBeNull();
    expect(screen.queryByText('QrTitle')).toBeNull();
  });

  it('renders an svg QR code on the QR tab and hides the link', async () => {
    const { container } = await renderComponent();
    fireEvent.click(screen.getByText('GetQr'));

    expect(screen.getByText('QrTitle')).toBeTruthy();
    expect(screen.getByText('QRDescription')).toBeTruthy();
    expect(findQr(container)).not.toBeNull();
    expect(screen.queryByText('https://stripe.example/verify/1')).toBeNull();
  });

  it('removes the QR code when switching back to the link tab', async () => {
    const { container } = await renderComponent();
    fireEvent.click(screen.getByText('GetQr'));
    fireEvent.click(screen.getByText('CopyLink'));

    expect(findQr(container)).toBeNull();
    expect(screen.getByText('https://stripe.example/verify/1')).toBeTruthy();
  });

  it('does not offer the QR tab on mobile devices', async () => {
    const ua = vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148'
    );
    await renderComponent();
    expect(screen.queryByText('GetQr')).toBeNull();
    ua.mockRestore();
  });
});
