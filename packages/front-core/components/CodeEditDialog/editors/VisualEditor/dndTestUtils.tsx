import React from 'react';
import { DndProvider as DndProviderUntyped, useDrag } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { act, createEvent, fireEvent } from '@testing-library/react';

export const DndProvider = DndProviderUntyped as unknown as React.ComponentType<{
  backend: unknown;
  children?: React.ReactNode;
}>;

export const withDnd = (ui: React.ReactNode) => <DndProvider backend={HTML5Backend}>{ui}</DndProvider>;

export const createDataTransfer = () => ({
  dropEffect: 'none',
  effectAllowed: 'all',
  files: [],
  items: [],
  types: [],
  setData: () => {},
  getData: () => '',
  setDragImage: () => {}
});

// jsdom has no DragEvent, so clientX/clientY from the init dict are dropped; set them explicitly.
// react-dnd calls a target's hover() before storing the new pointer position, so the position
// seen by hover() is the one from the previous event; dragstart seeds it.
const fireDrag = (type: 'dragStart' | 'dragOver' | 'drop', node: Element, dataTransfer: unknown, clientY: number) => {
  const event = createEvent[type](node, { dataTransfer });
  Object.defineProperty(event, 'clientX', { value: 0 });
  Object.defineProperty(event, 'clientY', { value: clientY });
  fireEvent(node, event);
};

// HTML5Backend publishes the drag source on a zero-delay timeout after dragstart.
export const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

export const dragAndDrop = async (source: Element, target: Element, clientY = 0) => {
  const dataTransfer = createDataTransfer();
  fireDrag('dragStart', source, dataTransfer, clientY);
  await flush();
  fireDrag('dragOver', target, dataTransfer, clientY);
  fireDrag('drop', target, dataTransfer, clientY);
  fireEvent.dragEnd(source, { dataTransfer });
};

export const dragOver = async (source: Element, target: Element, clientY: number) => {
  const dataTransfer = createDataTransfer();
  fireDrag('dragStart', source, dataTransfer, clientY);
  await flush();
  fireDrag('dragOver', target, dataTransfer, clientY);
  fireEvent.dragEnd(source, { dataTransfer });
};

export const TestSource = ({ type, item = {} }: { type: string; item?: Record<string, unknown> }) => {
  const [, drag] = useDrag({ item: { type, ...item } } as never) as unknown as [unknown, (n: HTMLElement | null) => void];
  return (
    <div data-testid={`source-${type}`} ref={drag}>
      source
    </div>
  );
};
