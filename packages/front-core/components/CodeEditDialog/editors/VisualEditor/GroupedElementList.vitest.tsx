import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

import storage from 'helpers/storage';
import GroupedElementList from './components/ElementList/components/GroupedElementList';
import { withDnd, dragOver, TestSource } from './dndTestUtils';

vi.mock('helpers/storage', () => {
  const data: Record<string, string> = {};
  return {
    default: {
      getItem: (key: string) => data[key] ?? null,
      setItem: (key: string, value: string) => {
        data[key] = value;
      },
      removeItem: (key: string) => {
        delete data[key];
      },
      __reset: () => Object.keys(data).forEach((key) => delete data[key])
    }
  };
});


const List = GroupedElementList as React.ComponentType<Record<string, unknown>>;

const snippets = [
  { id: '1', name: 'Alpha', type: 'control', snippetGroup: { name: 'G1' } },
  { id: '2', name: 'Beta', type: 'control', snippetGroup: { name: 'G1' } },
  { id: '3', name: 'Gamma', type: 'control', snippetGroup: { name: 'G2' } }
];

const mockRect = (node: Element, top: number, bottom: number) =>
  vi.spyOn(node, 'getBoundingClientRect').mockReturnValue({ top, bottom, left: 0, right: 0, width: 0, height: bottom - top, x: 0, y: top, toJSON: () => ({}) });

describe('GroupedElementList', () => {
  beforeEach(() => {
    (storage as unknown as { __reset: () => void }).__reset();
  });

  it('renders group headers and their draggable elements', () => {
    render(withDnd(<List snippets={snippets} groups={[{ name: 'G1' }, { name: 'G2' }]} />));
    ['G1', 'G2', 'Alpha', 'Beta', 'Gamma'].forEach((text) => expect(screen.getByText(text)).toBeTruthy());
  });

  it('opens a group on header click', () => {
    const setActiveGroup = vi.fn();
    const setOpenGroup = vi.fn();
    render(
      withDnd(<List snippets={snippets} groups={[{ name: 'G1' }, { name: 'G2' }]} setActiveGroup={setActiveGroup} setOpenGroup={setOpenGroup} />)
    );
    screen.getByText('G1').click();
    expect(setActiveGroup).toHaveBeenCalledWith({ name: 'G1' });
    expect(setOpenGroup).toHaveBeenCalledWith(true);
  });

  it('filters elements by search', () => {
    render(withDnd(<List snippets={snippets} groups={[]} search="gam" />));
    expect(screen.queryByText('Alpha')).toBeNull();
    expect(screen.getByText('Gam')).toBeTruthy();
  });

  it('reorders groups when a group header is dragged over another group', async () => {
    const setItem = vi.spyOn(storage, 'setItem');
    render(withDnd(<List snippets={snippets} groups={[{ name: 'G1' }, { name: 'G2' }]} />));
    const g1 = screen.getByText('G1').closest('div') as HTMLElement;
    mockRect(g1, 0, 40);
    await dragOver(screen.getByText('G2'), g1, 5);
    expect(setItem).toHaveBeenCalledWith('sortGroups', expect.any(String));
  });

  it('reorders snippets within a group when dragged over a sibling', async () => {
    const { container } = render(
      withDnd(
        <>
          <TestSource type="control" item={{ index: 1 }} />
          <List snippets={snippets} groups={[{ name: 'G1' }, { name: 'G2' }]} />
        </>
      )
    );
    const toolbars = container.querySelectorAll('.MuiToolbar-root');
    mockRect(toolbars[0], 0, 40);
    await dragOver(screen.getByTestId('source-control'), toolbars[0], 5);
    const saved = JSON.parse(storage.getItem('sortSnippets') as string);
    expect(saved.G1.map((item: { name: string }) => item.name)).toEqual(['Beta', 'Alpha']);
  });

  it('does not reorder groups when a non-group item is dragged over a group header', async () => {
    render(
      withDnd(
        <>
          <TestSource type="control" item={{ index: 1 }} />
          <List snippets={snippets} groups={[{ name: 'G1' }, { name: 'G2' }]} />
        </>
      )
    );
    const g1 = screen.getByText('G1').closest('div') as HTMLElement;
    mockRect(g1, 0, 40);
    await dragOver(screen.getByTestId('source-control'), g1, 5);
    expect(storage.getItem('sortGroups')).toBeNull();
  });
});
