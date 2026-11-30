import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { HTML5Backend } from 'react-dnd-html5-backend';

import { Editor, withEditor } from './JsonSchemaProvider';

const dndProviderSpy = vi.fn();

vi.mock('react-dnd', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-dnd')>();
  return {
    ...actual,
    DndProvider: (props: { backend: unknown; children?: React.ReactNode }) => {
      dndProviderSpy(props.backend);
      const ActualProvider = actual.DndProvider as unknown as React.ComponentType<typeof props>;
      return <ActualProvider {...props} />;
    }
  };
});

describe('JsonSchemaProvider drag-and-drop wiring', () => {
  it('wraps children in DndProvider with the HTML5 backend', () => {
    render(
      <Editor value="{}" onChange={() => {}} onValidate={() => {}} handleSaveOnChange={true}>
        <span>child</span>
      </Editor>
    );

    expect(screen.getByText('child')).toBeTruthy();
    expect(dndProviderSpy).toHaveBeenCalledWith(HTML5Backend);
  });

  it('exposes editor context and a dnd context to nested components', () => {
    const Inner = withEditor(((props: Record<string, unknown>) => (
      <span data-testid="inner">
        {typeof props.moveElementTo}:{typeof props.createElementAt}:{typeof props.deleteElementAt}
      </span>
    )) as React.ComponentType<Record<string, unknown>>);

    render(
      <Editor value="{}" onChange={() => {}} onValidate={() => {}} handleSaveOnChange={true}>
        <Inner />
      </Editor>
    );

    expect(screen.getByTestId('inner').textContent).toBe('function:function:function');
  });
});
