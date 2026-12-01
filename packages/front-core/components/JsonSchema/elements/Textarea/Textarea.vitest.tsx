import React from 'react';
import { render, waitFor } from '@testing-library/react';
import { Quill } from 'react-quill-new';
import { describe, expect, it, vi } from 'vitest';
import Textarea from './index';

vi.mock('react-translate', () => ({
  translate: () => (Component: React.ComponentType<Record<string, unknown>>) => (props: Record<string, unknown>) => (
    <Component {...props} t={(key: string) => key} />
  ),
  Translate: ({ children }: { children?: React.ReactNode }) => <>{children}</>
}));
vi.mock('components/JsonSchema/components/ElementContainer', () => ({
  default: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
}));

const renderTextarea = (value: string, onChange = vi.fn()) =>
  render(<Textarea path={['field']} value={value} onChange={onChange} />);

describe('Textarea', () => {
  it('renders HTML value in the editor without throwing', async () => {
    const { container } = renderTextarea('<p>Hello</p>');

    await waitFor(() => expect(container.querySelector('.ql-editor')?.textContent).toContain('Hello'));
  });

  it('keeps lists and first-line indent from stored HTML', async () => {
    const { container } = renderTextarea(
      '<ul><li>item</li></ul><p class="first-line-indent-3em">indented</p>'
    );

    await waitFor(() => expect(container.querySelector('.ql-editor')?.textContent).toContain('indented'));
    const editor = container.querySelector('.ql-editor') as HTMLElement;
    expect(editor.querySelector('li')?.textContent).toBe('item');
    expect(editor.innerHTML).toContain('first-line-indent-3em');
  });

  it('calls onChange with HTML after an edit', async () => {
    const onChange = vi.fn();
    const { container } = renderTextarea('<p>Hello</p>', onChange);

    await waitFor(() => expect(container.querySelector('.ql-editor')).not.toBeNull());
    const quill = Quill.find(container.querySelector('.ql-container') as HTMLElement) as unknown as {
      insertText: (index: number, text: string, source: string) => void;
    };
    quill.insertText(0, 'Say ', 'user');

    await waitFor(() => expect(onChange).toHaveBeenCalled(), { timeout: 3000 });
    expect(onChange.mock.calls[0][0]).toContain('Say&nbsp;Hello');
    expect(onChange.mock.calls[0][0]).toMatch(/^<p>/);
  });
});
