import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { pressShortcut } from '../testHelpers/pressShortcut';
import hotkeys from './hotkeys';

const handler = vi.fn();

const append = (tag: string, attributes: Record<string, string> = {}) => {
  const element = document.createElement(tag);
  Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, value));
  document.body.appendChild(element);
  return element;
};

describe('hotkeys focused element filter', () => {
  beforeEach(() => {
    handler.mockReset();
    hotkeys('ctrl+z', handler);
  });

  afterEach(() => {
    hotkeys.unbind();
    document.body.innerHTML = '';
  });

  it.each(['text', 'checkbox', 'radio', 'range', 'button', 'file', 'reset', 'submit', 'color'])(
    'ignores a shortcut from an input of type %s',
    (type) => {
      pressShortcut('z', { ctrl: true }, append('input', { type }));

      expect(handler).not.toHaveBeenCalled();
    }
  );

  it.each(['textarea', 'select'])('ignores a shortcut from a %s', (tag) => {
    pressShortcut('z', { ctrl: true }, append(tag));

    expect(handler).not.toHaveBeenCalled();
  });

  it('ignores a shortcut from editable content', () => {
    const element = append('div');
    // jsdom does not implement isContentEditable
    Object.defineProperty(element, 'isContentEditable', { value: true });

    pressShortcut('z', { ctrl: true }, element);

    expect(handler).not.toHaveBeenCalled();
  });

  it.each([
    ['input', 'text'],
    ['input', 'checkbox'],
    ['textarea', undefined]
  ])('handles a shortcut from a read-only %s %s', (tag, type) => {
    pressShortcut('z', { ctrl: true }, append(tag, { readonly: '', ...(type && { type }) }));

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('handles a shortcut from a focused button element', () => {
    pressShortcut('z', { ctrl: true }, append('button'));

    expect(handler).toHaveBeenCalledTimes(1);
  });
});
