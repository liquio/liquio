import { describe, expect, it } from 'vitest';
import base from '../../../../../packages/front-core/translation/uk-UA';
import override from './uk-UA';

const keys = (value: unknown, path: string[] = []): string[] => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return [path.join('/')];
  return Object.entries(value).flatMap(([key, child]) => keys(child, [...path, key]));
};

describe('Ukrainian override', () => {
  it('has every key of the front-core Ukrainian file', () => {
    const present = new Set(keys(override));

    expect(keys(base).filter((key) => !present.has(key))).toEqual([]);
  });
});
