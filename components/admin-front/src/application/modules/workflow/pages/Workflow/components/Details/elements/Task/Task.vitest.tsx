import React from 'react';
import { render, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { createStore } from 'redux';
import { ThemeProvider } from '@mui/styles';
import { createTheme } from '@mui/material/styles';
import { describe, expect, it, vi } from 'vitest';

import TaskElement from './index';

vi.mock('react-translate', () => ({
  translate: () => (Component: React.ComponentType<Record<string, unknown>>) => (props: Record<string, unknown>) => (
    <Component {...props} t={(key: string) => key} />
  )
}));
vi.mock('components/Preloader', () => ({ default: () => <div>preloader</div> }));
vi.mock('components/JsonSchema', () => ({
  SchemaForm: () => null,
  handleChangeAdapter: () => () => undefined,
  validateData: () => []
}));
vi.mock('application/actions/tasks', () => ({
  requestTask: () => ({ type: 'noop' }),
  changeTaskData: () => ({ type: 'noop' }),
  saveTaskData: () => ({ type: 'noop' })
}));
vi.mock('actions/error', () => ({ addMessage: () => ({ type: 'noop' }) }));

const renderTask = (businessObject: { id: string; name?: string }, onChange: () => void) => {
  const element = { type: 'bpmn:Task', businessObject };
  const modeler = { get: () => ({ getAll: () => [element] }) };
  const store = createStore(() => ({ tasks: { actual: {} }, auth: { info: {}, userUnits: [] } }));
  const Component = TaskElement as unknown as React.ComponentType<Record<string, unknown>>;

  render(
    <ThemeProvider theme={createTheme()}>
    <Provider store={store}>
      <Component
        element={element}
        modeler={modeler}
        workflow={{ id: '940001' }}
        onChange={onChange}
        setBusy={vi.fn()}
        selectionId="Activity_abc"
      />
    </Provider>
    </ThemeProvider>
  );
  return element;
};

describe('TaskElement new task identity', () => {
  it('passes the new id and fallback name to onChange without mutating the element', async () => {
    const onChange = vi.fn();
    const element = renderTask({ id: 'Activity_abc' }, onChange);

    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(onChange).toHaveBeenCalledWith({ id: 'task-940001001', name: 'NewTask' });
    expect(element.businessObject.id).toBe('Activity_abc');
  });

  it('keeps an existing name', async () => {
    const onChange = vi.fn();
    renderTask({ id: 'Activity_abc', name: 'My task' }, onChange);

    await waitFor(() => expect(onChange).toHaveBeenCalledWith({ id: 'task-940001001', name: 'My task' }));
  });
});
