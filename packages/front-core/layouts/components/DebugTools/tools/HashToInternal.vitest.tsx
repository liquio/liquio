import React from 'react';
import { screen } from '@testing-library/react';
import { TranslatorProvider } from 'react-translate';
import { describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
// Relative path: admin-front resolves `translation/uk-UA` to its own file
import enGB from '../../../../translation/en-GB';
import HashToInternal from './HashToInternal';

vi.mock('services/eds', () => ({ default: { getSigner: vi.fn() } }));

describe('HashToInternal', () => {
  it('translates the button', () => {
    renderWithTheme(
      <TranslatorProvider translations={enGB as never}>
        <HashToInternal />
      </TranslatorProvider>
    );

    expect(screen.getByRole('button', { name: 'Rebuild' })).toBeTruthy();
  });
});
