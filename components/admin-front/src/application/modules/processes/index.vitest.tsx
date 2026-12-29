import React from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import en from 'core/translation/en-GB';
import processes from './index';

const { replace } = vi.hoisted(() => ({ replace: vi.fn() }));

vi.mock('store', () => ({ history: { replace } }));
vi.mock('./pages/ProcessesList', () => ({ default: () => null }));
vi.mock('./pages/UserProcessesList', () => ({ default: () => null }));

const translations = en as unknown as Record<string, Record<string, string>>;

describe('processes routes', () => {
  it('has an English text for every route title', () => {
    const titles = processes.routes.flatMap((route) => ('title' in route ? [route.title] : []));

    expect(titles.length).toBeGreaterThan(0);
    titles.forEach((title) => {
      expect(translations[(title as string).replace(/Title$/, '')]?.[title as string]).toBeTruthy();
    });
  });

  it('leads from a process to its journal without a title', () => {
    const route = processes.routes.find(({ path }) => path === '/process/:processId')!;
    const Page = route.component as React.ComponentType<{ processId: string }>;
    render(<Page processId="p1" />);

    expect(route).not.toHaveProperty('title');
    expect(replace).toHaveBeenCalledWith('/workflow/journal/p1');
  });
});
