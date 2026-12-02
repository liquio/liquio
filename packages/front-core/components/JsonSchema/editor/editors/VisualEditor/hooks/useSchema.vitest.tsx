import { useState } from 'react';
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSchema } from './useSchema';

const initial = JSON.stringify({ type: 'object', properties: { 'page-a': { type: 'object', properties: { f1: { type: 'string' }, f2: { type: 'string' } } }, 'page-b': { type: 'object', properties: {} } } });

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });

const setup = (start = initial) => {
  const onEmit = vi.fn();
  const hook = renderHook(
    ({ tick }: { tick: number }) => {
      const [value, setValue] = useState(start);
      void tick;
      return useSchema(value, (next) => { onEmit(next); setValue(next); });
    },
    { initialProps: { tick: 0 } },
  );
  return { onEmit, hook };
};

describe('useSchema', () => {
  afterEach(() => vi.restoreAllMocks());

  it('emits once when schema and current page change together', async () => {
    const { onEmit, hook } = setup();
    await flush();
    expect(onEmit).not.toHaveBeenCalled();
    act(() => {
      const properties = { ...hook.result.current.schema.properties, 'page-c': { type: 'object' } };
      hook.result.current.handleChange({ ...hook.result.current.schema, properties });
      hook.result.current.setCurrentPage('page-c');
    });
    await flush();
    expect(onEmit).toHaveBeenCalledTimes(1);
    expect(Object.keys(JSON.parse(onEmit.mock.calls[0][0]).properties)).toEqual(['page-a', 'page-b', 'page-c']);
    expect(hook.result.current.currentPage).toBe('page-c');
    await flush();
    expect(onEmit).toHaveBeenCalledTimes(1);
  });

  it('emits once when a field is added to the current page', async () => {
    const { onEmit, hook } = setup();
    act(() => hook.result.current.handleChangePageSchema({ type: 'object', properties: { added: { type: 'string' } } }));
    await flush();
    expect(onEmit).toHaveBeenCalledTimes(1);
    expect(onEmit.mock.calls[0][0]).toContain('added');
    await flush();
    expect(onEmit).toHaveBeenCalledTimes(1);
  });

  it('emits once for a functional updater deleting a field', async () => {
    const { onEmit, hook } = setup();
    act(() => hook.result.current.handleChange((previous) => {
      const properties = { ...previous.properties };
      const page = { ...properties['page-a'], properties: { ...properties['page-a'].properties } };
      delete page.properties!.f1;
      properties['page-a'] = page;
      return { ...previous, properties };
    }));
    await flush();
    expect(onEmit).toHaveBeenCalledTimes(1);
    expect(onEmit.mock.calls[0][0]).not.toContain('f1');
    await flush();
    expect(onEmit).toHaveBeenCalledTimes(1);
  });

  it('does not emit when only the onChange identity changes', async () => {
    const { onEmit, hook } = setup();
    hook.rerender({ tick: 1 });
    hook.rerender({ tick: 2 });
    await flush();
    expect(onEmit).not.toHaveBeenCalled();
  });

  it('keeps the previous schema and does not emit on invalid parent value', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onEmit = vi.fn();
    const hook = renderHook(({ value }: { value: string }) => useSchema(value, onEmit), { initialProps: { value: initial } });
    const before = hook.result.current.schema;
    hook.rerender({ value: '{' });
    await flush();
    expect(hook.result.current.schema).toBe(before);
    expect(onEmit).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0][0]).toBe('Invalid JSON schema:');
  });
});
