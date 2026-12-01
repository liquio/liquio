import { render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { combineReducers, createStore } from 'redux';
import { describe, expect, it, vi } from 'vitest';

import SchemaForm from './SchemaForm';

vi.mock('application/actions/task', () => ({ deleteDocumentAttach: vi.fn() }));
vi.mock('components/JsonSchema/elements', () => ({ default: {} }));

const store = createStore(
  combineReducers({
    auth: (state = { info: {}, userUnits: [] }) => state,
  }),
);

const Throwing = () => {
  throw new Error('boom');
};
const Plain = () => <input data-testid="plain" />;

describe('SchemaForm control boundary', () => {
  it('contains a throwing control and keeps the other control usable', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const props = {
      path: [] as string[],
      customControls: { Throwing, Plain },
      rootDocument: { data: {} },
      onChange: () => undefined,
    };
    render(
      <Provider store={store}>
        <SchemaForm {...(props as Record<string, unknown>)} path={['bad']} schema={{ control: 'Throwing', type: 'string' } as never} />
        <SchemaForm {...(props as Record<string, unknown>)} path={['good']} schema={{ control: 'Plain', type: 'string' } as never} />
      </Provider>,
    );

    expect(screen.getByTestId('plain')).toBeInTheDocument();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    spy.mockRestore();
  });
});
