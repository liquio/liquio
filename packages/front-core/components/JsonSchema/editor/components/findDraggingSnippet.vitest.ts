import { describe, it, expect } from 'vitest';
import { findDraggingSnippet } from './findDraggingSnippet';

describe('findDraggingSnippet', () => {
  const items = [{ id: 1, name: 'a' }, { id: 'b', name: 'b' }];
  it('matches numeric and string ids', () => {
    expect(findDraggingSnippet(items, '1')).toBe(items[0]);
    expect(findDraggingSnippet(items, 'b')).toBe(items[1]);
  });
  it('returns null when nothing matches or no drag', () => {
    expect(findDraggingSnippet(items, 'x')).toBeNull();
    expect(findDraggingSnippet(items, null)).toBeNull();
  });
});
