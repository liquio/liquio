import { fireEvent } from '@testing-library/react';

interface Modifiers {
  ctrl?: boolean;
  shift?: boolean;
  meta?: boolean;
}

const KEYS: Record<string, { code: string; keyCode: number }> = {
  '/': { code: 'Slash', keyCode: 191 },
  Control: { code: 'ControlLeft', keyCode: 17 },
  Shift: { code: 'ShiftLeft', keyCode: 16 },
  Meta: { code: 'MetaLeft', keyCode: 91 }
};

const describeKey = (key: string) =>
  KEYS[key] ?? { code: `Key${key.toUpperCase()}`, keyCode: key.toUpperCase().charCodeAt(0) };

// Sends the whole keydown/keyup sequence a browser would, with `key`, `code` and `keyCode` set.
// `layoutKey` is the character a non-Latin layout produces for the same physical key.
export const pressShortcut = (
  key: string,
  { ctrl = false, shift = false, meta = false }: Modifiers = {},
  target: Element = document.body,
  layoutKey: string = key
) => {
  const flags = { ctrlKey: ctrl, shiftKey: shift, metaKey: meta };
  const held = [ctrl && 'Control', shift && 'Shift', meta && 'Meta'].filter(Boolean) as string[];
  const main = { ...describeKey(key), key: layoutKey, ...flags };

  held.forEach((name) => fireEvent.keyDown(target, { key: name, ...describeKey(name), ...flags }));
  fireEvent.keyDown(target, main);
  fireEvent.keyUp(target, main);
  held.forEach((name) => fireEvent.keyUp(target, { key: name, ...describeKey(name) }));
};

export const appendElement = (tag: 'input' | 'textarea', type?: string) => {
  const element = document.createElement(tag);
  if (type) element.setAttribute('type', type);
  document.body.appendChild(element);
  return element;
};
