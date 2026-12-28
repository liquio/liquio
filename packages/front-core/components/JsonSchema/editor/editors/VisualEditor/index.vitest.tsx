import { Profiler, useEffect, useState } from 'react';
import { DndContext } from '@dnd-kit/core';
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import renderWithTheme from 'core/testHelpers/renderWithTheme';
import { VisualEditor } from './index';

vi.mock('components/JsonSchema/elements', () => ({ default: {} }));
vi.mock('react-translate', () => ({ useTranslate: () => (key: string) => key }));

const NEW_ID = 'page-1700000000000';
const make = (pages: Record<string, string>) => JSON.stringify({
  type: 'object',
  properties: Object.fromEntries(Object.entries(pages).map(([id, description]) => [id, { type: 'object', description, properties: {} }])),
});
const initial = make({ 'page-a': 'A', 'page-b': 'B' });

let renders = 0;
const onEmit = vi.fn();

let setExternal: (value: string) => void = () => {};

const Host = () => {
  const [value, setValue] = useState(initial);
  const [external, setExternalState] = useState('');
  setExternal = setExternalState;
  useEffect(() => { if (external) setValue(external); }, [external]);
  return (
    <Profiler id="host" onRender={() => { renders += 1; }}>
      <DndContext>
        <VisualEditor value={value} onChange={(next) => { onEmit(next); setValue(next); }} />
      </DndContext>
    </Profiler>
  );
};

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });

const expectNoLoop = async (errorSpy: ReturnType<typeof vi.spyOn>) => {
  await flush();
  const emits = onEmit.mock.calls.length;
  const count = renders;
  await flush();
  expect(onEmit.mock.calls.length).toBe(emits);
  expect(renders).toBe(count);
  expect(errorSpy.mock.calls.some((call: unknown[]) => String(call[0]).includes('Maximum update depth'))).toBe(false);
};

const keys = (call: number) => Object.keys(JSON.parse(onEmit.mock.calls[call][0]).properties);

describe('VisualEditor', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    renders = 0;
    onEmit.mockReset();
    vi.spyOn(Date, 'now').mockReturnValue(1700000000000);
    errorSpy = vi.spyOn(console, 'error');
  });
  afterEach(() => vi.restoreAllMocks());

  it('emits nothing on mount and selects the first page', async () => {
    renderWithTheme(<Host />);
    await expectNoLoop(errorSpy);
    expect(onEmit).not.toHaveBeenCalled();
    expect(screen.getAllByText('page-a')).toHaveLength(2);
  });

  it('adds a page with a single emit and no loop', async () => {
    renderWithTheme(<Host />);
    fireEvent.click(screen.getByRole('button', { name: 'AddPage' }));
    await expectNoLoop(errorSpy);
    expect(onEmit).toHaveBeenCalledTimes(1);
    expect(keys(0)).toEqual(['page-a', 'page-b', NEW_ID]);
    expect(screen.getAllByText(NEW_ID)).toHaveLength(2);
    expect(screen.getAllByText('☰')).toHaveLength(3);
  });

  it('deletes the selected page with a single emit and no loop', async () => {
    renderWithTheme(<Host />);
    fireEvent.click(screen.getAllByText('page-b')[0]);
    await flush();
    const icon = screen.getAllByText('page-b')[0].closest('div')!.querySelector('svg')!;
    fireEvent.click(icon);
    await expectNoLoop(errorSpy);
    expect(onEmit).toHaveBeenCalledTimes(1);
    expect(keys(0)).toEqual(['page-a']);
    expect(screen.queryByText('page-b')).toBeNull();
    expect(screen.getAllByText('page-a')).toHaveLength(2);
  });

  it('selects a page without emitting', async () => {
    renderWithTheme(<Host />);
    fireEvent.click(screen.getAllByText('page-b')[0]);
    await expectNoLoop(errorSpy);
    expect(onEmit).not.toHaveBeenCalled();
    expect(screen.getAllByText('page-b')).toHaveLength(2);
  });

  it('applies an external value change without echo', async () => {
    renderWithTheme(<Host />);
    await flush();
    act(() => setExternal(make({ 'page-x': 'X' })));
    await expectNoLoop(errorSpy);
    expect(screen.getAllByText('page-x').length).toBeGreaterThan(0);
    expect(onEmit).not.toHaveBeenCalled();
  });
});
