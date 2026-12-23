import React from 'react';
import { render, waitFor } from '@testing-library/react';
import hotkeys from 'hotkeys-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { appendElement, pressShortcut } from '../../testHelpers/pressShortcut';
import BPMNEditor from './BPMNEditor';

const { undo, redo } = vi.hoisted(() => ({ undo: vi.fn(), redo: vi.fn() }));

vi.mock('bpmn-js/lib/Modeler', () => ({
  default: class {
    on() {}
    off() {}
    destroy() {}
    importXML() {}
    saveXML(_options: unknown, callback: (error: null, xml: string) => void) {
      callback(null, '<xml/>');
    }
    get() {
      return { undo, redo };
    }
  }
}));

const mountEditor = async (blockHotkeys = false) => {
  const view = render(<BPMNEditor blockHotkeys={blockHotkeys} />);
  // hotkeys are bound on update, not on mount
  view.rerender(<BPMNEditor blockHotkeys={blockHotkeys} id="updated" />);
  await waitFor(() => expect(view.container.querySelector('#updated')).not.toBeNull());
  await Promise.resolve();
};

describe('BPMNEditor shortcuts', () => {
  beforeEach(() => {
    undo.mockReset();
    redo.mockReset();
  });

  afterEach(() => {
    hotkeys.unbind();
    document.body.innerHTML = '';
  });

  it.each([{ ctrl: true }, { meta: true }])('undoes on z with %o', async (modifiers) => {
    await mountEditor();

    pressShortcut('z', modifiers);

    expect(undo).toHaveBeenCalledTimes(1);
    expect(redo).not.toHaveBeenCalled();
  });

  it.each([{ ctrl: true }, { meta: true }])('redoes on shift+z with %o', async (modifiers) => {
    await mountEditor();

    pressShortcut('z', { ...modifiers, shift: true });

    expect(redo).toHaveBeenCalledTimes(1);
    expect(undo).not.toHaveBeenCalled();
  });

  it('undoes on a Ukrainian layout', async () => {
    await mountEditor();

    pressShortcut('z', { ctrl: true }, document.body, 'я');

    expect(undo).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['input', 'text'],
    ['textarea', undefined],
    ['input', 'checkbox']
  ] as const)('ignores ctrl+z while %s %s is focused', async (tag, type) => {
    await mountEditor();

    pressShortcut('z', { ctrl: true }, appendElement(tag, type));

    expect(undo).not.toHaveBeenCalled();
  });

  it('does nothing when hotkeys are blocked', async () => {
    await mountEditor(true);

    pressShortcut('z', { ctrl: true });

    expect(undo).not.toHaveBeenCalled();
  });
});
