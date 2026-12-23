import React from 'react';
import { render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/styles';
import { createTheme } from '@mui/material/styles';
import { Provider } from 'react-redux';
import { createStore } from 'redux';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { appendElement, pressShortcut } from 'core/testHelpers/pressShortcut';
import LeftSidebar from 'core/layouts/LeftSidebar';

vi.mock('actions/app', () => ({ setOpenSidebar: () => ({ type: 'sidebar' }) }));
vi.mock('actions/auth', () => ({ toggleDebugMode: () => ({ type: 'toggleDebugMode' }) }));
vi.mock('actions/error', () => ({ closeError: () => ({ type: 'closeError' }) }));
vi.mock('components/Preloader/ProgressLine', () => ({ default: () => null }));
vi.mock('components/Scrollbar', () => ({
  default: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
}));
vi.mock('components/Snackbars', () => ({ default: () => null }));
vi.mock('helpers/checkAccess', () => ({ default: () => false }));
vi.mock('layouts/components/Header', () => ({ default: () => null }));
vi.mock('layouts/components/Navigator', () => ({ default: () => null }));
vi.mock('layouts/components/DebugTools', () => ({ default: () => null }));
vi.mock('components/BreadCrumbs', () => ({ default: () => null }));

const state = {
  app: { openSidebar: true },
  errors: { list: [] },
  auth: { debugMode: false, userUnits: [], info: { onboardingTaskId: 'task' } }
};

const dispatched: string[] = [];
const Layout = LeftSidebar as unknown as React.ComponentType<Record<string, unknown>>;

const mountLayout = async () => {
  const store = createStore((current = state, action: { type: string }) => {
    dispatched.push(action.type);
    return current;
  });

  const view = render(
    <Provider store={store}>
      <ThemeProvider theme={createTheme()}>
        <React.Suspense fallback={null}>
          <Layout location={{}} title="Page">
            page content
          </Layout>
        </React.Suspense>
      </ThemeProvider>
    </Provider>
  );
  // the layout loads lazy parts, its effects run once they resolve
  await screen.findByText('page content');
  return view;
};

const toggles = () => dispatched.filter((type) => type === 'toggleDebugMode').length;

describe('front-core LeftSidebar shortcut', () => {
  beforeEach(() => {
    dispatched.length = 0;
  });

  it('toggles debug mode on ctrl+x', async () => {
    await mountLayout();

    pressShortcut('x', { ctrl: true });

    expect(toggles()).toBe(1);
  });

  it('ignores ctrl+x while a checkbox is focused', async () => {
    await mountLayout();
    const checkbox = appendElement('input', 'checkbox');

    pressShortcut('x', { ctrl: true }, checkbox);

    expect(toggles()).toBe(0);
    checkbox.remove();
  });

  it('stops listening after unmount', async () => {
    (await mountLayout()).unmount();

    pressShortcut('x', { ctrl: true });

    expect(toggles()).toBe(0);
  });
});
