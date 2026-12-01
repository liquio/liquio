import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import checkAccess from 'helpers/checkAccess';
import WorkflowCategoryList from './index';

/* eslint-disable @typescript-eslint/no-explicit-any */
let captured: any;

vi.mock('@dnd-kit/core', async (orig) => ({
  ...(await orig<typeof import('@dnd-kit/core')>()),
  DndContext: (props: any) => {
    captured = props;
    return <>{props.children}</>;
  },
}));
vi.mock('application/actions/workflow', () => ({
  requestWorkflowCategories: vi.fn(),
  updateWorkflowCategory: vi.fn(),
  createWorkflowCategory: vi.fn(),
  deleteWorkflowCategory: vi.fn(),
}));
vi.mock('core/helpers/configLoader', () => ({ getConfig: () => ({ application: { name: 'test' } }) }));
vi.mock('react-translate', () => ({ translate: () => (c: unknown) => c }));
vi.mock('react-redux', () => ({ connect: () => (c: unknown) => c }));
vi.mock('layouts/LeftSidebar', () => ({
  default: ({ children }: React.PropsWithChildren) => <>{children}</>,
}));
vi.mock('helpers/checkAccess', () => ({ default: vi.fn() }));
vi.mock('components/JsonSchema/elements/StringElement', () => ({
  default: ({ value, onChange }: any) => (
    <input value={value} onChange={(e) => onChange(e.target.value)} />
  ),
}));
vi.mock('components/Preloader/ProgressLine', () => ({ default: () => null }));

const WorkflowCategoryListAny = WorkflowCategoryList as any;

const categories = [
  { id: 1, name: 'Category A', parentId: null, createdAt: '2026-01-01' },
  { id: 2, name: 'Category B', parentId: 1, createdAt: '2026-01-01' },
  { id: 3, name: 'Category C', parentId: 0, createdAt: '2026-01-01' },
];

const setup = () => {
  const actions = {
    requestWorkflowCategories: vi.fn().mockResolvedValue(categories),
    updateWorkflowCategory: vi.fn().mockResolvedValue({}),
    createWorkflowCategory: vi.fn().mockResolvedValue({}),
    deleteWorkflowCategory: vi.fn().mockResolvedValue({}),
  };
  render(
    <WorkflowCategoryListAny
      t={(k: string) => k}
      classes={{}}
      categories={categories}
      actions={actions}
      userInfo={{}}
      userUnits={[]}
      location={{}}
      title="x"
    />,
  );
  return actions;
};

const drop = async (active: string, over: string | null) => {
  await (captured.onDragEnd as any)({ active: { id: active }, over: over ? { id: over } : null });
};

describe('WorkflowCategoryList', () => {
  beforeEach(() => {
    captured = undefined;
    vi.mocked(checkAccess).mockReturnValue(true);
  });

  it('mounts without errors and shows every category', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const actions = setup();
    await waitFor(() => expect(screen.getByText('Category B')).toBeTruthy());
    expect(screen.getByText('Category A')).toBeTruthy();
    expect(screen.getByText('Category C')).toBeTruthy();
    expect(actions.requestWorkflowCategories).toHaveBeenCalledWith({ count: 1000 });
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('renders handles and the top level zone for editable users', async () => {
    setup();
    await waitFor(() => expect(screen.getAllByLabelText('DragCategory')).toHaveLength(3));
    expect(screen.getByRole('region', { name: 'TopLevelDropZone' })).toBeTruthy();
  });

  it('renders the plain tree for read-only users', async () => {
    vi.mocked(checkAccess).mockReturnValue(false);
    setup();
    await waitFor(() => expect(screen.getByText('Category A')).toBeTruthy());
    expect(screen.queryAllByLabelText('EditCategory')).toHaveLength(0);
    expect(screen.queryAllByLabelText('DragCategory')).toHaveLength(0);
    expect(screen.queryByRole('region')).toBeNull();
    expect(screen.queryByText('CreateCategory')).toBeNull();
  });

  it('moves a category onto another category', async () => {
    const actions = setup();
    await waitFor(() => expect(captured).toBeTruthy());
    await drop('category-drag-3', 'category-drop-1');
    await waitFor(() => expect(actions.updateWorkflowCategory).toHaveBeenCalledTimes(1));
    expect(actions.updateWorkflowCategory).toHaveBeenCalledWith(3, {
      id: 3,
      name: 'Category C',
      parentId: 1,
      createdAt: '2026-01-01',
    });
    await waitFor(() =>
      expect(actions.requestWorkflowCategories).toHaveBeenCalledTimes(2),
    );
  });

  it('moves a category to the top level', async () => {
    const actions = setup();
    await waitFor(() => expect(captured).toBeTruthy());
    await drop('category-drag-2', 'category-drop-top-level');
    await waitFor(() =>
      expect(actions.updateWorkflowCategory).toHaveBeenCalledWith(2, {
        id: 2,
        name: 'Category B',
        parentId: 0,
        createdAt: '2026-01-01',
      }),
    );
  });

  it('ignores invalid drops', async () => {
    const actions = setup();
    await waitFor(() => expect(captured).toBeTruthy());
    await drop('category-drag-1', 'category-drop-2');
    await drop('category-drag-1', 'category-drop-1');
    await drop('category-drag-2', 'category-drop-1');
    await drop('category-drag-3', 'category-drop-top-level');
    await drop('category-drag-3', null);
    expect(actions.updateWorkflowCategory).not.toHaveBeenCalled();
  });

  it('disables drop targets of the dragged node and its descendants', async () => {
    setup();
    await waitFor(() => expect(captured).toBeTruthy());
    await (captured.onDragStart as any)({ active: { id: 'category-drag-1' } });
    await waitFor(() =>
      expect(screen.getByTestId('category-drop-1').getAttribute('data-disabled')).toBe('true'),
    );
    expect(screen.getByTestId('category-drop-2').getAttribute('data-disabled')).toBe('true');
    expect(screen.getByTestId('category-drop-3').getAttribute('data-disabled')).toBe('false');
  });

  const openMove = async (name: string) => {
    await waitFor(() => expect(screen.getByText(name)).toBeTruthy());
    const row = screen.getByText(name).closest('[data-testid]') as HTMLElement;
    fireEvent.click(within(row).getByLabelText('EditCategory'));
    fireEvent.click(await screen.findByText('MoveCategory'));
  };

  it('moves through the dialog', async () => {
    const actions = setup();
    await openMove('Category B');
    fireEvent.mouseDown(await screen.findByRole('combobox'));
    fireEvent.click(await screen.findByRole('option', { name: 'TopLevel' }));
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() =>
      expect(actions.updateWorkflowCategory).toHaveBeenCalledWith(2, {
        id: 2,
        name: 'Category B',
        parentId: 0,
        createdAt: '2026-01-01',
      }),
    );
  });

  it('offers no self or descendant options', async () => {
    setup();
    await openMove('Category A');
    fireEvent.mouseDown(await screen.findByRole('combobox'));
    const options = (await screen.findAllByRole('option')).map((o) => o.textContent);
    expect(options).toEqual(['TopLevel', 'Category C']);
  });

  it('renames with the full record', async () => {
    const actions = setup();
    await waitFor(() => expect(screen.getByText('Category B')).toBeTruthy());
    const row = screen.getByText('Category B').closest('[data-testid]') as HTMLElement;
    fireEvent.click(within(row).getByLabelText('EditCategory'));
    fireEvent.click((await screen.findAllByText('EditCategory')).find((e) => e.closest('li'))!);
    const input = (await screen.findAllByRole('textbox')).find(
      (i) => (i as HTMLInputElement).value === 'Category B',
    )!;
    fireEvent.change(input, { target: { value: 'Renamed' } });
    fireEvent.click(screen.getByText('Save', { selector: 'button' }));
    await waitFor(() =>
      expect(actions.updateWorkflowCategory).toHaveBeenCalledWith(2, {
        id: 2,
        name: 'Renamed',
        parentId: 1,
        createdAt: '2026-01-01',
      }),
    );
  });
});
