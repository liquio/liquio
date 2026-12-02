export const findDraggingSnippet = <T extends { id?: unknown }>(elements: T[], draggingId: unknown): T | null => {
  if (draggingId === null || draggingId === undefined || draggingId === '') return null;
  return elements.find((item) => String(item.id ?? '') === String(draggingId)) || null;
};
