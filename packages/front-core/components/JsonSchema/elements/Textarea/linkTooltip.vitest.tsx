import React from 'react';
import { render } from '@testing-library/react';
import { TranslatorProvider } from 'react-translate';
import { describe, expect, it, vi } from 'vitest';

import deDE from 'translation/de-DE';
import enGB from 'translation/en-GB';
import frFR from 'translation/fr-FR';
import nlNL from 'translation/nl-NL';
import ukUA from 'translation/uk-UA';
import Textarea from './index';

vi.mock('components/JsonSchema/components/ElementContainer', () => ({
  default: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
}));

const PROPERTIES = [
  '--ql-link-enter',
  '--ql-link-save',
  '--ql-link-visit',
  '--ql-link-edit',
  '--ql-link-remove'
];

const KEYS = [
  'LinkTooltipEnterLink',
  'LinkTooltipSave',
  'LinkTooltipVisitUrl',
  'LinkTooltipEdit',
  'LinkTooltipRemove'
] as const;

const Editor = Textarea as unknown as React.ComponentType<Record<string, unknown>>;

const renderEditors = (translations: unknown, ...names: string[]) =>
  render(
    <TranslatorProvider translations={translations as never}>
      {names.map((name) => (
        <Editor key={name} path={[name]} value="" />
      ))}
    </TranslatorProvider>
  );

const labelsOf = (editor: Element) =>
  PROPERTIES.map((property) => (editor as HTMLElement).style.getPropertyValue(property));

describe('Textarea link pop-up', () => {
  it.each([
    ['en-GB', enGB],
    ['uk-UA', ukUA],
    ['de-DE', deDE],
    ['fr-FR', frFR],
    ['nl-NL', nlNL]
  ])('has its five texts in %s', (_locale, texts) => {
    const elements = texts.Elements as Record<string, string>;

    KEYS.forEach((key) => {
      expect(elements[key]).toBeTruthy();
      expect(elements[key]).not.toBe(key);
    });
  });

  it.each([
    ['English', enGB, ['"Enter link:"', '"Save"', '"Visit URL:"', '"Edit"', '"Remove"']],
    [
      'German',
      deDE,
      ['"Link eingeben:"', '"Speichern"', '"URL aufrufen:"', '"Bearbeiten"', '"Entfernen"']
    ]
  ])('is labelled in %s', (_language, texts, labels) => {
    const { container } = renderEditors(texts, 'field');

    expect(labelsOf(container.querySelector('.text-editor') as Element)).toEqual(labels);
  });

  it('keeps quotes, backslashes, markup and line breaks of a label as text', () => {
    const changed = {
      ...enGB,
      Elements: { ...enGB.Elements, LinkTooltipEdit: 'a "b" \\ <b>c</b>; }\nd' }
    };

    const { container } = renderEditors(changed, 'field');

    const editor = container.querySelector('.text-editor') as HTMLElement;
    expect(editor.style.getPropertyValue('--ql-link-edit')).toBe(
      '"a \\"b\\" \\\\ <b>c</b>; }\\a d"'
    );
    expect(editor.style).toHaveLength(PROPERTIES.length);
    expect(editor.querySelector('b, style')).toBeNull();
  });

  it('is labelled in every editor of the page', () => {
    const { container } = renderEditors(enGB, 'first', 'second');

    const editors = Array.from(container.querySelectorAll('.text-editor'));
    expect(editors).toHaveLength(2);
    editors.forEach((editor) => expect(labelsOf(editor)[0]).toBe('"Enter link:"'));
  });
});
