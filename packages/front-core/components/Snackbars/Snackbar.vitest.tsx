import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { TranslatorProvider } from 'react-translate';
import { afterEach, describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
import renderHTML from 'helpers/renderHTML';
import german from 'translation/de-DE';
import english from 'translation/en-GB';
import Snackbar from './Snackbar';

vi.mock('store', () => ({ default: { getState: () => ({}) } }));

const shown = (error: Record<string, unknown>, texts: Record<string, unknown> = english) => {
  renderWithTheme(
    <TranslatorProvider translations={texts}>
      <Snackbar error={{ autoClose: false, ...error }} onClose={vi.fn()} />
    </TranslatorProvider>
  );
  return screen.getByRole('alert');
};

afterEach(cleanup);

describe('Snackbar text', () => {
  it('translates a known key and fills in its data', () => {
    const text = shown({ message: 'TokenExpiring', data: { diff: 5 } }).textContent;

    expect(text).toBe(english.Errors.TokenExpiring.replace('{{diff}}', '5'));
  });

  it('translates a known key into the chosen language', () => {
    const text = shown({ message: 'UserCreated' }, german).textContent;

    expect(text).toBe(german.Errors.UserCreated);
  });

  it.each([
    ['English text that is not a key', 'Restart complete'],
    ['a text already translated into German', german.Errors.UserCreated],
    ['a Ukrainian text with Latin letters and "!"', 'Ключ JSON збережено!'],
    ['an all-Cyrillic text', 'Користувач успішно створений'],
    ['a text that starts with "Errors."', 'Errors.UserCreated'],
    ['a server sentence with dots', 'Request to api.example.com failed. See Errors. Try again.']
  ])('shows %s as it is', (_name, message) => {
    expect(shown({ message }).textContent).toBe(message);
  });

  it('shows the content instead of the message', () => {
    const popup = shown({ message: 'UserCreated', content: <b>Own content</b> });

    expect(popup.textContent).toBe('Own content');
    expect(screen.getByText('Own content').tagName).toBe('B');
  });

  it('renders HTML in a message through renderHTML', () => {
    const message =
      '<p>Saved <b>now</b>, <a href="https://example.com">open</a></p><script>alert(1)</script>';
    const { container } = render(<span>{renderHTML(message)}</span>);
    const expected = container.innerHTML;
    cleanup();

    const popup = shown({ message });

    expect(popup.innerHTML).toContain('<b tabindex="0">now</b>');
    expect(popup.innerHTML).toContain(expected.replace(/^<span>/, '>'));
  });
});
