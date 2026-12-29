import React from 'react';
import { render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SingleKeyRegister } from './SingleKeyRegister';

const { created, withFallbacks } = vi.hoisted(() => ({
  created: [] as unknown[],
  withFallbacks: (overrides: Record<string, unknown>) =>
    new Proxy(overrides, {
      has: (_target, key) => key !== 'then',
      get: (target, key) => (key === 'then' ? undefined : (target[key as string] ?? (() => ({ type: 'noop' }))))
    })
}));

vi.mock('helpers/queueFactory', async (importOriginal) => {
  const actual = await importOriginal<typeof import('helpers/queueFactory')>();
  return {
    ...actual,
    createQueue: (options?: Parameters<typeof actual.createQueue>[0]) => {
      const queue = actual.createQueue(options);
      created.push(queue);
      return queue;
    }
  };
});
vi.mock('helpers/configLoader', () => ({ getConfig: () => ({ application: { environment: 'test' } }), loadConfig: async () => ({}) }));
vi.mock('react-translate', () => ({
  translate: () => (Component: React.ComponentType<Record<string, unknown>>) => (props: Record<string, unknown>) => (
    <Component {...props} t={(key: string) => key} />
  )
}));
vi.mock('components/JsonSchema', async () => ({ ChangeEvent: (await import('components/JsonSchema/ChangeEvent')).default }));
vi.mock('components/Select', () => ({ default: () => null }));
vi.mock('components/JsonSchema/components/ElementContainer', () => ({
  default: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
}));
vi.mock('components/JsonSchema/components/FieldLabel', () => ({ default: () => null }));
vi.mock('application/actions/task', () => withFallbacks({}));
vi.mock('application/actions/registry', () => withFallbacks({}));

const baseProps = (taskId: string, overrides: Record<string, unknown> = {}) => {
  const records = [{ id: 1, stringified: 'one' }];
  return {
    taskId,
    keyId: 7,
    path: ['reg'],
    stepName: 'step1',
    originDocument: { data: {} },
    rootDocument: { data: {} },
    value: null,
    onChange: vi.fn(),
    onImportCallback: vi.fn(),
    actions: { handleStore: vi.fn(async () => undefined), setBusyRegister: vi.fn() },
    registerActions: {
      loadTask: vi.fn(),
      requestRegisterKeyRecords: vi.fn(async () => records),
      requestRegisterKeyRecordsFilter: vi.fn(async () => records),
      updateTaskDocumentValues: vi.fn()
    },
    ...overrides
  };
};

const asProps = (props: ReturnType<typeof baseProps>) => props as unknown as React.ComponentProps<typeof SingleKeyRegister>;

describe('SingleKeyRegister queue (real queue@7)', () => {
  beforeEach(() => {
    created.length = 0;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('runs the queued init job and fires the end handler after the queue drains', async () => {
    const props = baseProps('skr-single');
    render(<SingleKeyRegister {...asProps(props)} />);

    await waitFor(() => expect(props.registerActions.requestRegisterKeyRecords).toHaveBeenCalledWith(7, expect.anything()));
    await waitFor(() => expect(props.onImportCallback).toHaveBeenCalled());
    await waitFor(() => expect(props.actions.handleStore).toHaveBeenCalled());
    expect(props.actions.setBusyRegister).toHaveBeenLastCalledWith(false);
  });

  it('replaces the end handler when another control on the same task is created', async () => {
    const first = baseProps('skr-shared');
    const second = baseProps('skr-shared');
    render(<SingleKeyRegister {...asProps(first)} />);
    render(<SingleKeyRegister {...asProps(second)} />);

    await waitFor(() => expect(second.onImportCallback).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(first.onImportCallback).not.toHaveBeenCalled();
  });

  it('removes its end handler on unmount', async () => {
    const props = baseProps('skr-unmount');
    const { unmount } = render(<SingleKeyRegister {...asProps(props)} />);
    unmount();

    await new Promise((resolve) => setTimeout(resolve, 60));

    expect(props.onImportCallback).not.toHaveBeenCalled();
  });
});

describe('SingleKeyRegister search', () => {
  const searchOf = async (
    taskId: string,
    search: string,
    path: Array<string | number>,
    data: Record<string, unknown>
  ) => {
    const props = baseProps(taskId, {
      search,
      path,
      filtersFromSchema: true,
      rootDocument: { data }
    });
    render(<SingleKeyRegister {...asProps(props)} />);

    const request = props.registerActions.requestRegisterKeyRecords;
    await waitFor(() => expect(request).toHaveBeenCalled());
    return (request.mock.calls[0] as unknown[])[1];
  };

  const data = { step1: { region: 'r', list: [{}, { region: 'r1' }] } };

  it.each([
    ['(data)', '(data) => data.step1.region'],
    ['(data, objectPath)', "(data, objectPath) => objectPath.get(data, 'step1.region')"],
    [
      'a template literal with ${index}',
      '(data) => { const index = "region"; return `${data.step1[`${index}`]}`; }'
    ]
  ])('sends what a search with %s gives', async (name, search) => {
    const options = await searchOf(`skr-search-${name}`, search, ['reg'], data);

    expect(options).toMatchObject({ search_equal: 'r' });
  });

  it.each([
    ['outside an array', ['reg'], 'step1'],
    ['in an array', ['list', 1, 'reg'], 'step1/list/1']
  ])('passes the path beside the control %s', async (name, path, expected) => {
    const search = "(data, objectPath, parentPath) => parentPath.join('/')";

    const options = await searchOf(`skr-parent-${name}`, search, path, data);

    expect(options).toMatchObject({ search_equal: expected });
  });
});
