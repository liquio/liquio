export interface Category {
  id: number | string;
  name: string;
  parentId?: number | string | null;
  [key: string]: unknown;
}

export interface CategoryNode extends Category {
  children: CategoryNode[];
}

export interface ParentOption {
  id: string;
  name: string;
  depth: number;
}

export const TOP_LEVEL_DROP_ID = 'category-drop-top-level';

const DROP_PREFIX = 'category-drop-';
const DRAG_PREFIX = 'category-drag-';

const idSet = (list: Category[]) => new Set(list.map((item) => String(item.id)));

export const isRootParent = (parentId: Category['parentId'], ids: Set<string>): boolean =>
  parentId === null ||
  parentId === undefined ||
  parentId === 0 ||
  parentId === '0' ||
  !ids.has(String(parentId));

export const getEffectiveParentId = (list: Category[], item: Category): number =>
  isRootParent(item.parentId, idSet(list)) ? 0 : Number(item.parentId);

const compareByName = (a: Category, b: Category) =>
  String(a.name ?? '').localeCompare(String(b.name ?? ''));

const groupByParent = (list: Category[]) => {
  const ids = idSet(list);
  const roots: Category[] = [];
  const byParent = new Map<string, Category[]>();

  list.forEach((item) => {
    if (isRootParent(item.parentId, ids)) {
      roots.push(item);
      return;
    }
    const key = String(item.parentId);
    byParent.set(key, [...(byParent.get(key) || []), item]);
  });

  return { roots, byParent };
};

export const buildCategoryTree = (list: Category[]): CategoryNode[] => {
  const { roots, byParent } = groupByParent(list);
  const visited = new Set<string>();

  const build = (item: Category): CategoryNode => {
    visited.add(String(item.id));
    const children = (byParent.get(String(item.id)) || [])
      .filter((child) => !visited.has(String(child.id)))
      .sort(compareByName)
      .map(build);
    return { ...item, children };
  };

  const result = [...roots].sort(compareByName).map(build);

  const leftovers = list
    .filter((item) => !visited.has(String(item.id)))
    .sort(compareByName);
  leftovers.forEach((item) => {
    if (!visited.has(String(item.id))) {
      result.push(build(item));
    }
  });

  return result;
};

export const collectDescendantIds = (list: Category[], id: Category['id']): Set<string> => {
  const { byParent } = groupByParent(list);
  const result = new Set<string>();
  const rootId = String(id);
  const stack = [rootId];

  while (stack.length) {
    const current = stack.pop() as string;
    (byParent.get(current) || []).forEach((child) => {
      const childId = String(child.id);
      if (childId !== rootId && !result.has(childId)) {
        result.add(childId);
        stack.push(childId);
      }
    });
  }

  return result;
};

export const isInvalidDropTarget = (
  list: Category[],
  draggedId: Category['id'],
  targetId: Category['id'],
): boolean =>
  String(targetId) === String(draggedId) ||
  collectDescendantIds(list, draggedId).has(String(targetId));

export const dropIdFor = (id: Category['id']): string => `${DROP_PREFIX}${id}`;

export const dragIdFor = (id: Category['id']): string => `${DRAG_PREFIX}${id}`;

export const parseCategoryDndId = (dndId: string | number): string | null => {
  const value = String(dndId);
  if (value.startsWith(DROP_PREFIX) && value !== TOP_LEVEL_DROP_ID) {
    return value.slice(DROP_PREFIX.length);
  }
  if (value.startsWith(DRAG_PREFIX)) {
    return value.slice(DRAG_PREFIX.length);
  }
  return null;
};

export const resolveDrop = (
  list: Category[],
  draggedId: Category['id'] | null | undefined,
  overId: string | number | null | undefined,
): number | null => {
  if (
    draggedId === null ||
    draggedId === undefined ||
    overId === null ||
    overId === undefined
  ) {
    return null;
  }

  const dragged = list.find((item) => String(item.id) === String(draggedId));
  if (!dragged) return null;

  let parentId: number;
  if (overId === TOP_LEVEL_DROP_ID) {
    parentId = 0;
  } else {
    const targetId = String(overId).startsWith(DROP_PREFIX) ? parseCategoryDndId(overId) : null;
    if (targetId === null) return null;
    const target = list.find((item) => String(item.id) === targetId);
    if (!target || isInvalidDropTarget(list, dragged.id, target.id)) return null;
    parentId = Number(target.id);
  }

  return parentId === getEffectiveParentId(list, dragged) ? null : parentId;
};

export const toUpdatePayload = (
  list: Category[],
  item: Category,
  overrides: { name?: string; parentId?: number },
): Record<string, unknown> => {
  const { children, expanded, ...record } = item as Category & {
    children?: unknown;
    expanded?: unknown;
  };
  void children;
  void expanded;

  return {
    ...record,
    ...(overrides.name !== undefined ? { name: overrides.name } : {}),
    parentId: overrides.parentId ?? getEffectiveParentId(list, item),
  };
};

export const getParentOptions = (list: Category[], movingId: Category['id']): ParentOption[] => {
  const excluded = collectDescendantIds(list, movingId);
  excluded.add(String(movingId));
  const options: ParentOption[] = [];

  const walk = (nodes: CategoryNode[], depth: number) => {
    nodes.forEach((node) => {
      if (excluded.has(String(node.id))) return;
      options.push({ id: String(node.id), name: node.name, depth });
      walk(node.children, depth + 1);
    });
  };
  walk(buildCategoryTree(list), 0);

  return options;
};

export const getExpandableIds = (nodes: CategoryNode[]): string[] =>
  nodes.flatMap((node) =>
    node.children.length ? [String(node.id), ...getExpandableIds(node.children)] : [],
  );
