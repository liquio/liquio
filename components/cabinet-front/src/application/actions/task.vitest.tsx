import React from 'react';
import { screen } from '@testing-library/react';
import { TranslatorProvider } from 'react-translate';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
import Snackbar from 'components/Snackbars/Snackbar';
import enGB from 'translation/en-GB';
import { getPaymentInfo } from './task';

const { post } = vi.hoisted(() => ({ post: vi.fn() }));

vi.mock('helpers/configLoader', () => ({ getConfig: () => ({ application: {} }), loadConfig: vi.fn() }));
vi.mock('services/api', () => ({ post, get: vi.fn(), put: vi.fn(), del: vi.fn() }));
vi.mock('store', () => ({ default: { getState: () => ({}), dispatch: vi.fn() } }));
vi.mock('components/JsonSchema', () => ({ handleSilentTriggers: vi.fn() }));
vi.mock('@sentry/browser', () => ({ captureException: vi.fn() }));

const shownError = async (response: Record<string, unknown>) => {
  post.mockRejectedValue(new Error(JSON.stringify(response)));
  const dispatch = vi.fn();

  await getPaymentInfo(1, {})(dispatch);

  const error = dispatch.mock.calls[0][0].payload;
  renderWithTheme(
    <TranslatorProvider translations={enGB}>
      <Snackbar error={{ autoClose: false, message: error.message, data: error.data }} onClose={vi.fn()} />
    </TranslatorProvider>
  );
  return { error, text: screen.getByRole('alert').textContent };
};

describe('payment provider error', () => {
  beforeEach(() => {
    post.mockReset();
  });

  it('keeps the provider text as data of a translated error', async () => {
    const { error, text } = await shownError({ errorMessage: 'Card declined' });

    expect(error.message).toBe('PaymentProviderError');
    expect(error.data).toEqual({ message: 'Card declined' });
    expect(text).toBe('Payment provider error: Card declined');
  });

  it('adds the field errors to the provider text', async () => {
    const { error } = await shownError({
      errorMessage: 'Bad request',
      fieldErrors: [{ errorMessage: 'No amount' }, { errorMessage: 'No phone' }]
    });

    expect(error.data).toEqual({ message: 'Bad request - No amount\nNo phone' });
  });

  it('shows the whole response when it has no error message', async () => {
    const { error } = await shownError({ code: 7 });

    expect(error.data).toEqual({ message: '{"code":7}' });
  });
});
