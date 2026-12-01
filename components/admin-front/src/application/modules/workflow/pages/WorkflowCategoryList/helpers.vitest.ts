import { describe, expect, it } from 'vitest';
import {
  TOP_LEVEL_DROP_ID,
  buildCategoryTree,
  collectDescendantIds,
  dragIdFor,
  dropIdFor,
  getExpandableIds,
  getParentOptions,
  isInvalidDropTarget,
  parseCategoryDndId,
  resolveDrop,
  toUpdatePayload,
} from './helpers';

const list = [
  { id: 1, name: 'A', parentId: null },
  { id: 2, name: 'B', parentId: 1 },
  { id: 3, name: 'C', parentId: 2 },
  { id: 4, name: 'D', parentId: 0 },
];

describe('buildCategoryTree', () => {
  it('nests by parentId and treats null/undefined/0/"0" as roots', () => {
    const tree = buildCategoryTree([
      { id: 1, name: 'a', parentId: null },
      { id: 2, name: 'b' },
      { id: 3, name: 'c', parentId: 0 },
      { id: 4, name: 'd', parentId: '0' },
      { id: 5, name: 'e', parentId: 1 },
    ]);
    expect(tree.map((n) => n.id)).toEqual([1, 2, 3, 4]);
    expect(tree[0].children.map((n) => n.id)).toEqual([5]);
  });

  it('places orphans at the root and sorts siblings by name', () => {
    const tree = buildCategoryTree([
      { id: 1, name: 'z', parentId: 99 },
      { id: 2, name: 'a', parentId: null },
    ]);
    expect(tree.map((n) => n.name)).toEqual(['a', 'z']);
  });

  it('survives a cycle and places every node once', () => {
    const tree = buildCategoryTree([
      { id: 1, name: 'a', parentId: 2 },
      { id: 2, name: 'b', parentId: 1 },
    ]);
    const ids: string[] = [];
    const walk = (nodes: typeof tree) =>
      nodes.forEach((n) => {
        ids.push(String(n.id));
        walk(n.children);
      });
    walk(tree);
    expect(ids.sort()).toEqual(['1', '2']);
  });
});

describe('collectDescendantIds', () => {
  it('includes grandchildren and excludes self', () => {
    expect([...collectDescendantIds(list, 1)].sort()).toEqual(['2', '3']);
  });

  it('is cycle-safe', () => {
    const cyc = [
      { id: 1, name: 'a', parentId: 2 },
      { id: 2, name: 'b', parentId: 1 },
    ];
    expect([...collectDescendantIds(cyc, 1)]).toEqual(['2']);
  });
});

describe('isInvalidDropTarget', () => {
  it('rejects self and descendants only', () => {
    expect(isInvalidDropTarget(list, 1, 1)).toBe(true);
    expect(isInvalidDropTarget(list, 1, 2)).toBe(true);
    expect(isInvalidDropTarget(list, 1, 3)).toBe(true);
    expect(isInvalidDropTarget(list, 2, 1)).toBe(false);
    expect(isInvalidDropTarget(list, 2, 4)).toBe(false);
  });
});

describe('resolveDrop', () => {
  it('returns the new parent id', () => {
    expect(resolveDrop(list, 2, dropIdFor(4))).toBe(4);
    expect(resolveDrop(list, '2', dropIdFor('4'))).toBe(4);
    expect(resolveDrop(list, 2, TOP_LEVEL_DROP_ID)).toBe(0);
  });

  it('returns null for invalid or no-op drops', () => {
    expect(resolveDrop(list, 1, dropIdFor(3))).toBeNull();
    expect(resolveDrop(list, 1, dropIdFor(1))).toBeNull();
    expect(resolveDrop(list, 2, dropIdFor(1))).toBeNull();
    expect(resolveDrop(list, 4, TOP_LEVEL_DROP_ID)).toBeNull();
    expect(
      resolveDrop([{ id: 9, name: 'o', parentId: 77 }], 9, TOP_LEVEL_DROP_ID),
    ).toBeNull();
    expect(resolveDrop(list, 2, dropIdFor(99))).toBeNull();
    expect(resolveDrop(list, 2, 'editor-drop-zone')).toBeNull();
    expect(resolveDrop(list, 2, null)).toBeNull();
    expect(resolveDrop(list, null, TOP_LEVEL_DROP_ID)).toBeNull();
    expect(resolveDrop(list, 99, TOP_LEVEL_DROP_ID)).toBeNull();
  });
});

describe('dnd ids', () => {
  it('round trips and rejects foreign ids', () => {
    expect(parseCategoryDndId(dropIdFor(5))).toBe('5');
    expect(parseCategoryDndId(dragIdFor('7'))).toBe('7');
    expect(parseCategoryDndId(TOP_LEVEL_DROP_ID)).toBeNull();
    expect(parseCategoryDndId('editor-drop-zone')).toBeNull();
  });
});

describe('toUpdatePayload', () => {
  it('keeps record fields, strips client keys and applies overrides', () => {
    const item = { id: 2, name: 'B', parentId: 1, createdAt: 'x', children: [], expanded: true };
    expect(toUpdatePayload(list, item, { name: 'N' })).toEqual({
      id: 2,
      name: 'N',
      parentId: 1,
      createdAt: 'x',
    });
    expect(toUpdatePayload(list, item, { parentId: 0 }).parentId).toBe(0);
  });

  it('uses 0 for null and orphan parents', () => {
    expect(toUpdatePayload(list, list[0], {}).parentId).toBe(0);
    const orphan = { id: 9, name: 'o', parentId: 77 };
    expect(toUpdatePayload([orphan], orphan, {}).parentId).toBe(0);
  });
});

describe('getParentOptions', () => {
  it('excludes the moved node and descendants, keeps depth and order', () => {
    expect(getParentOptions(list, 2)).toEqual([
      { id: '1', name: 'A', depth: 0 },
      { id: '4', name: 'D', depth: 0 },
    ]);
    expect(getParentOptions(list, 4).map((o) => [o.id, o.depth])).toEqual([
      ['1', 0],
      ['2', 1],
      ['3', 2],
    ]);
  });
});

describe('getExpandableIds', () => {
  it('returns only nodes with children', () => {
    expect(getExpandableIds(buildCategoryTree(list))).toEqual(['1', '2']);
  });
});
