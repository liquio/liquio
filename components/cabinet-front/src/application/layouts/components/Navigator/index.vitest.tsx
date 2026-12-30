import React from 'react';
import { fireEvent, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { TranslatorProvider } from 'react-translate';
import { createStore } from 'redux';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
import enGB from 'translation/en-GB';
import Navigator from '.';

vi.mock('helpers/configLoader', () => ({
  getConfig: () => ({ application: {} }),
  loadConfig: vi.fn()
}));
vi.mock('store', () => ({
  default: { getState: () => ({ auth: { info: {} } }), dispatch: vi.fn(), subscribe: vi.fn() },
  history: {}
}));
vi.mock('application', () => ({ getModules: () => [] }));
vi.mock('actions/auth', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  logout: vi.fn()
}));
vi.mock('modules/tasks/components/CreateTaskButton', () => ({ default: () => null }));
vi.mock('components/Scrollbar', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>
}));

beforeEach(() => {
  localStorage.clear();
});

const item = (name: string, access?: unknown, extra: Record<string, unknown> = {}) => ({
  path: `/${name}`,
  name,
  translations: { en: name },
  ...(access === undefined ? {} : { access }),
  ...extra
});

const renderMenu = (navigationTree: unknown[], userUnits: { id: number }[] = []) =>
  renderWithTheme(
    <Provider
      store={createStore(() => ({
        auth: { userUnits, info: {} },
        app: { navigationTree, uiFilters: [] }
      }))}
    >
      <TranslatorProvider translations={enGB as never}>
        <MemoryRouter>
          <Navigator handleDrawerToggle={vi.fn()} />
        </MemoryRouter>
      </TranslatorProvider>
    </Provider>
  );

const link = (name: string) => screen.queryByRole('link', { name });

const category = (name: string, access: unknown, children: unknown[]) =>
  item(name, access, { id: name, children });

const pathlessCategory = (name: string, children: unknown[]) => ({
  name,
  translations: { en: name },
  children
});

describe('Navigator', () => {
  it.each([
    ['empty', {}],
    ['null', null],
    ['missing', undefined]
  ])('shows an item with %s access rules', (_case, access) => {
    renderMenu([item('v07', access)]);

    expect(link('v07')).toHaveAttribute('href', '/v07');
  });

  it.each([
    ['userHasUnit', { userHasUnit: [7] }, [{ id: 7 }], []],
    ['isUnitedUser', { isUnitedUser: false }, [], [{ id: 1 }]]
  ])('applies a %s rule', (_rule, access, allowed, denied) => {
    const view = renderMenu([item('secret', access)], denied);
    expect(link('secret')).not.toBeInTheDocument();
    view.unmount();

    renderMenu([item('secret', access)], allowed);
    expect(link('secret')).toBeInTheDocument();
  });

  it('shows children and third-level items without rules', () => {
    renderMenu([
      category('parent', {}, [
        item('child', {}),
        item('group', null, { children: [item('third', {}), item('hidden', { userHasUnit: [7] })] })
      ])
    ]);

    fireEvent.click(screen.getByText('parent'));
    expect(link('child')).toBeInTheDocument();
    fireEvent.click(screen.getByText('group'));

    expect(link('third')).toBeInTheDocument();
    expect(link('hidden')).not.toBeInTheDocument();
  });

  it('keeps a parent with an unmet rule hidden together with its children', () => {
    renderMenu([category('parent', { userHasUnit: [7] }, [item('child', {})])]);

    expect(screen.queryByText('parent')).not.toBeInTheDocument();
    expect(screen.queryByText('child')).not.toBeInTheDocument();
  });

  it('shows the only child of a category without a page instead of the heading', () => {
    renderMenu([pathlessCategory('parent', [item('child')])]);

    expect(link('child')).toBeVisible();
    expect(link('child')).toHaveAttribute('href', '/child');
    expect(screen.queryByText('parent')).not.toBeInTheDocument();
  });

  it('shows the only allowed child without a heading', () => {
    renderMenu([
      pathlessCategory('parent', [item('child'), item('refused', { userHasUnit: [7] })])
    ]);

    expect(link('child')).toBeVisible();
    expect(screen.queryByText('parent')).not.toBeInTheDocument();
    expect(screen.queryByText('refused')).not.toBeInTheDocument();
  });

  it('shows the only child when the category is saved as expanded', () => {
    localStorage.setItem('expandedCategories', 'parent');

    renderMenu([pathlessCategory('parent', [item('child')])]);

    expect(link('child')).toBeVisible();
    expect(screen.queryByText('parent')).not.toBeInTheDocument();
  });

  it('keeps the heading of a category with its own page and one child', () => {
    renderMenu([category('parent', undefined, [item('child')])]);

    expect(link('parent')).toHaveAttribute('href', '/parent');
    expect(screen.getByText('parent')).toBeVisible();
    expect(link('child')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('parent'));

    expect(link('child')).toBeVisible();
    expect(link('child')).toHaveAttribute('href', '/child');
  });

  it('toggles the children of a category with several allowed items', () => {
    renderMenu([pathlessCategory('parent', [item('first'), item('second')])]);
    expect(screen.getByText('parent')).toBeVisible();
    expect(link('first')).not.toBeInTheDocument();
    expect(link('second')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('parent'));
    expect(link('first')).toBeVisible();
    expect(link('second')).toBeVisible();

    fireEvent.click(screen.getByText('parent'));
    expect(link('first')).not.toBeInTheDocument();
    expect(link('second')).not.toBeInTheDocument();
  });

  it('shows the only child group without a heading and opens its items', () => {
    renderMenu([
      pathlessCategory('parent', [item('group', undefined, { children: [item('third')] })])
    ]);

    expect(screen.queryByText('parent')).not.toBeInTheDocument();
    expect(screen.getByText('group')).toBeVisible();
    expect(link('third')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('group'));

    expect(link('third')).toBeVisible();
  });
});
