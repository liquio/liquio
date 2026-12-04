import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import WorkflowList from './index';

const { userInfo, userUnits, dispatch, tableData, counter } = vi.hoisted(() => ({
  userInfo: { userId: 'me' },
  userUnits: [] as unknown[],
  dispatch: vi.fn(),
  counter: { mounts: 0 },
  tableData: {
    data: [
      { id: 1, name: 'one', errorsSubscribers: [] },
      { id: 2, name: 'two', errorsSubscribers: [] }
    ],
    filters: {},
    loading: false,
    actions: {} as Record<string, unknown>
  }
}));

vi.mock('react-translate', () => ({
  translate: () => (Component: React.ComponentType<Record<string, unknown>>) => (props: Record<string, unknown>) => (
    <Component {...props} t={(key: string) => key} />
  )
}));
vi.mock('react-redux', () => ({
  connect: () => (Component: React.ComponentType<Record<string, unknown>>) => (props: Record<string, unknown>) => (
    <Component {...props} userInfo={userInfo} userUnits={userUnits} />
  ),
  useDispatch: () => dispatch
}));
vi.mock('hooks/asModulePage', () => ({ default: (Component: unknown) => Component }));
vi.mock('layouts/LeftSidebar', () => ({ default: ({ children }: { children?: React.ReactNode }) => <div>{children}</div> }));
vi.mock('helpers/checkAccess', () => ({ default: () => true }));
vi.mock('helpers/urlHashParams', () => ({ default: () => ({}) }));
vi.mock('application/endPoints/workflow', () => ({ default: {} }));
vi.mock('application/endPoints/test_workflow', () => ({ default: {} }));
vi.mock('./variables/dataTableSettings', () => ({ default: () => ({}) }));
vi.mock('components/ConfirmDialog', () => ({ default: () => null }));
vi.mock('./components/WorkflowTableToolbar', () => ({
  default: ({ selectedRowsData }: { selectedRowsData: unknown[] }) => {
    const [dialog, setDialog] = React.useState(false);
    React.useEffect(() => {
      counter.mounts += 1;
    }, []);
    return (
      <div>
        <button onClick={() => setDialog(true)}>open</button>
        {dialog ? <span>dialog open</span> : null}
        <span data-testid="selected">{selectedRowsData.length}</span>
      </div>
    );
  }
}));
vi.mock('components/DataTable', () => ({
  default: ({
    CustomToolbar,
    actions
  }: {
    CustomToolbar: React.ComponentType;
    actions: { onRowsSelect: (ids: number[]) => void };
  }) => (
    <div>
      <CustomToolbar />
      <button onClick={() => actions.onRowsSelect([1])}>rerender</button>
    </div>
  )
}));
vi.mock('services/dataTable/useTable', () => ({ default: () => tableData }));
vi.mock('actions/users', () => ({ searchUsers: () => async () => [] }));
vi.mock('actions/favorites', () => ({ getFavorites: () => async () => ({}) }));
vi.mock('application/actions/tags', () => ({ getTagList: () => async () => [] }));
vi.mock('actions/workflow', () => ({
  requestWorkflows: () => async () => [],
  subscribeToProcess: () => async () => undefined,
  unSubscribeToProcess: () => async () => undefined
}));

const renderList = () =>
  render(<WorkflowList title="t" location={{ pathname: '/w' }} history={{ push: () => undefined }} />);

describe('WorkflowList toolbar', () => {
  it('keeps the toolbar mounted and its dialog open across list re-renders', () => {
    counter.mounts = 0;
    renderList();

    fireEvent.click(screen.getByRole('button', { name: 'open' }));
    fireEvent.click(screen.getByRole('button', { name: 'rerender' }));

    expect(screen.getByText('dialog open')).toBeInTheDocument();
    expect(counter.mounts).toBe(1);
  });

  it('passes fresh props to the mounted toolbar after a re-render', async () => {
    renderList();
    await screen.findByTestId('selected');
    const before = screen.getByTestId('selected').textContent;

    fireEvent.click(screen.getByRole('button', { name: 'rerender' }));

    expect(before).toBe('0');
    expect(screen.getByTestId('selected').textContent).toBe('1');
  });
});
