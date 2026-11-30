import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

import DraggableElement from './components/ElementList/components/DraggableElement';
import { withDnd, dragOver, flush, TestSource } from './dndTestUtils';

const Element = DraggableElement as React.ComponentType<Record<string, unknown>>;

const rect = (node: Element, top: number, bottom: number) =>
  vi.spyOn(node, 'getBoundingClientRect').mockReturnValue({ top, bottom, left: 0, right: 0, width: 0, height: bottom - top, x: 0, y: top, toJSON: () => ({}) });

describe('DraggableElement', () => {
  it('renders the element name and highlights the search match', () => {
    render(withDnd(<Element element={{ type: 'control', name: 'My Input' }} search="inp" />));
    expect(screen.getByText('Inp').tagName).toBe('MARK');
  });

  it('calls setActiveSnippet and setCreateSnippet on click', () => {
    const setActiveSnippet = vi.fn();
    const setCreateSnippet = vi.fn();
    const element = { type: 'control', name: 'Input' };
    render(withDnd(<Element element={element} setActiveSnippet={setActiveSnippet} setCreateSnippet={setCreateSnippet} />));
    screen.getByRole('button').click();
    expect(setActiveSnippet).toHaveBeenCalledWith(element);
    expect(setCreateSnippet).toHaveBeenCalledWith(true, 'control');
  });

  it('dims the element while it is being dragged', async () => {
    render(withDnd(<Element element={{ type: 'control', name: 'Input' }} />));
    const button = screen.getByRole('button');
    expect(button.style.opacity).toBe('1');
    const dataTransfer = { setData: () => {}, setDragImage: () => {}, effectAllowed: 'all' };
    fireEvent.dragStart(button, { dataTransfer });
    await flush();
    expect(button.style.opacity).toBe('0.5');
    fireEvent.dragEnd(button, { dataTransfer });
    await flush();
    expect(button.style.opacity).toBe('1');
  });

  it('exposes a drop handler id on the button', () => {
    render(withDnd(<Element element={{ type: 'control', name: 'Input' }} />));
    expect(screen.getByRole('button').getAttribute('data-handler-id')).toBeTruthy();
  });

  it('calls moveSnippet when another element is dragged over it past the midpoint', async () => {
    const moveSnippet = vi.fn();
    const { container } = render(
      withDnd(
        <>
          <TestSource type="control" item={{ index: 3 }} />
          <Element element={{ type: 'control', name: 'Input' }} index={1} moveSnippet={moveSnippet} />
        </>
      )
    );
    const toolbar = container.querySelector('.MuiToolbar-root') as HTMLElement;
    rect(toolbar, 100, 140);
    // dragIndex(3) > hoverIndex(1): moves only when cursor is in the upper half
    await dragOver(screen.getByTestId('source-control'), toolbar, 105);
    expect(moveSnippet).toHaveBeenCalledTimes(1);
    expect(moveSnippet).toHaveBeenCalledWith(3, 1);
  });

  it('does not call moveSnippet when the cursor is in the wrong half', async () => {
    const moveSnippet = vi.fn();
    const { container } = render(
      withDnd(
        <>
          <TestSource type="control" item={{ index: 3 }} />
          <Element element={{ type: 'control', name: 'Input' }} index={1} moveSnippet={moveSnippet} />
        </>
      )
    );
    const toolbar = container.querySelector('.MuiToolbar-root') as HTMLElement;
    rect(toolbar, 100, 140);
    await dragOver(screen.getByTestId('source-control'), toolbar, 140);
    expect(moveSnippet).not.toHaveBeenCalled();
  });

  it('ignores items of unaccepted types', async () => {
    const moveSnippet = vi.fn();
    const { container } = render(
      withDnd(
        <>
          <TestSource type="group" item={{ index: 3 }} />
          <Element element={{ type: 'control', name: 'Input' }} index={1} moveSnippet={moveSnippet} />
        </>
      )
    );
    const toolbar = container.querySelector('.MuiToolbar-root') as HTMLElement;
    rect(toolbar, 100, 140);
    await dragOver(screen.getByTestId('source-group'), toolbar, 105);
    expect(moveSnippet).not.toHaveBeenCalled();
  });
});
