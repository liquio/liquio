import React from 'react';
import { render } from '@testing-library/react';
import { ThemeProvider } from '@mui/styles';
import { createTheme } from '@mui/material/styles';
import { Provider } from 'react-redux';
import { createStore } from 'redux';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { appendElement, pressShortcut } from 'core/testHelpers/pressShortcut';
import LeftSidebar from './LeftSidebar';

vi.mock('actions/app', () => ({ setOpenSidebar: () => ({ type: 'sidebar' }) }));
vi.mock('actions/auth', () => ({ toggleDebugMode: () => ({ type: 'toggleDebugMode' }) }));
vi.mock('actions/error', () => ({ closeError: () => ({ type: 'closeError' }) }));
vi.mock('helpers/checkAccess', () => ({ default: () => false }));
vi.mock('layouts/components/Header', () => ({ default: () => null }));
vi.mock('layouts/components/Navigator', () => ({ default: () => null }));
vi.mock('layouts/components/DebugTools', () => ({ default: () => null }));

const state = {
  app: { openSidebar: true },
  errors: { list: [] },
  auth: { debugMode: false, userUnits: [], info: { onboardingTaskId: 'task' } }
};

const dispatched: string[] = [];
const Layout = LeftSidebar as unknown as React.ComponentType<Record<string, unknown>>;

const mountLayout = () => {
  const store = createStore((current = state, action: { type: string }) => {
    dispatched.push(action.type);
    return current;
  });

  return render(
    <Provider store={store}>
      <ThemeProvider theme={Object.assign(createTheme(), { navigator: { width: 300, drawerPaper: {} } })}>
        <Layout location={{}} title="Page" />
      </ThemeProvider>
    </Provider>
  );
};

const toggles = () => dispatched.filter((type) => type === 'toggleDebugMode').length;

describe('LeftSidebar shortcut', () => {
  beforeEach(() => {
    dispatched.length = 0;
  });

  it('toggles debug mode on ctrl+x', () => {
    mountLayout();

    pressShortcut('x', { ctrl: true });

    expect(toggles()).toBe(1);
  });

  it('ignores ctrl+x while a checkbox is focused', () => {
    mountLayout();
    const checkbox = appendElement('input', 'checkbox');

    pressShortcut('x', { ctrl: true }, checkbox);

    expect(toggles()).toBe(0);
    checkbox.remove();
  });

  it('stops listening after unmount', () => {
    mountLayout().unmount();

    pressShortcut('x', { ctrl: true });

    expect(toggles()).toBe(0);
  });
});
