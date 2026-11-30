import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import SchemaItem from './components/SchemaItem';
import { withDnd, dragAndDrop, dragOver, flush, createDataTransfer, TestSource } from './dndTestUtils';

vi.mock('./components/PropertyList', () => ({
  default: ({ isOver, canDrop }: { isOver: boolean; canDrop: boolean }) => (
    <div data-testid="property-list" data-over={String(isOver)} data-can-drop={String(canDrop)} />
  )
}));

vi.mock('./components/ElementIdDialog', () => ({
  default: ({ open, onSave }: { open: boolean; onSave: (id: string) => void }) =>
    open ? (
      <button data-testid="id-dialog" onClick={() => onSave('newId')}>
        save id
      </button>
    ) : null
}));

vi.mock('./components/ExistedElementDialog', () => ({
  default: ({ open, onSave }: { open: boolean; onSave: () => void }) =>
    open ? (
      <button data-testid="existed-dialog" onClick={() => onSave()}>
        use existing
      </button>
    ) : null
}));

const Item = SchemaItem as React.ComponentType<Record<string, unknown>>;

const setup = (props: Record<string, unknown> = {}, sourceType = 'control') => {
  const handlers = {
    setSelection: vi.fn(),
    createElementAt: vi.fn(),
    deleteElementAt: vi.fn(),
    isElementExists: vi.fn(() => false)
  };
  const utils = render(
    withDnd(
      <>
        <TestSource type={sourceType} item={{ defaultData: { id: 'x' } }} />
        <Item path={['a', 'b']} value={{ description: 'Title' }} elementType={{}} {...handlers} {...props} />
      </>
    )
  );
  const card = utils.container.querySelector('.MuiCard-root') as HTMLElement;
  return { ...utils, ...handlers, card, source: screen.getByTestId(`source-${sourceType}`) };
};

describe('SchemaItem', () => {
  it('renders title and path and handles selection and delete clicks', () => {
    const { setSelection, deleteElementAt } = setup();
    expect(screen.getByText('Title')).toBeTruthy();
    expect(screen.getByText('a.b')).toBeTruthy();
    screen.getByText('Title').click();
    expect(setSelection).toHaveBeenCalledWith(['a', 'b']);
    screen.getByRole('button').click();
    expect(deleteElementAt).toHaveBeenCalledWith(['a', 'b']);
  });

  it('marks the card as a drop target while an accepted item hovers over it', async () => {
    const { card, source } = setup();
    expect(screen.getByTestId('property-list').getAttribute('data-over')).toBe('false');
    fireEvent.dragStart(source, { dataTransfer: createDataTransfer() });
    await flush();
    expect(screen.getByTestId('property-list').getAttribute('data-can-drop')).toBe('true');
    await dragOver(source, card, 5);
    expect(screen.getByTestId('property-list').getAttribute('data-over')).toBe('false');
  });

  it('opens the element id dialog on drop and creates the element', async () => {
    const { card, source, createElementAt } = setup();
    await dragAndDrop(source, card, 5);
    fireEvent.click(await screen.findByTestId('id-dialog'));
    expect(createElementAt).toHaveBeenCalledTimes(1);
    expect(createElementAt.mock.calls[0][0]).toMatchObject({ type: 'control', defaultData: { id: 'x' } });
    expect(createElementAt.mock.calls[0][1]).toEqual(['a', 'b']);
    expect(createElementAt.mock.calls[0][2]).toBe('newId');
    expect(screen.queryByTestId('id-dialog')).toBeNull();
  });

  it('accepts container items as well', async () => {
    const { card, source } = setup({}, 'container');
    await dragAndDrop(source, card, 5);
    expect(await screen.findByTestId('id-dialog')).toBeTruthy();
  });

  it('does not open the dialog for unaccepted item types', async () => {
    const { card, source } = setup({}, 'function');
    await dragAndDrop(source, card, 5);
    expect(screen.queryByTestId('id-dialog')).toBeNull();
  });

  it('asks for confirmation when the element id already exists', async () => {
    const isElementExists = vi.fn(() => true);
    const { card, source, createElementAt } = setup({ isElementExists });
    await dragAndDrop(source, card, 5);
    fireEvent.click(await screen.findByTestId('id-dialog'));
    expect(isElementExists).toHaveBeenCalledWith('newId', ['a', 'b']);
    expect(createElementAt).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByTestId('existed-dialog'));
    expect(createElementAt.mock.calls[0][2]).toBe('newId');
  });
});
