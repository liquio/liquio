import React from 'react';
import { render } from '@testing-library/react';
import { ThemeProvider } from '@mui/styles';
import { createTheme } from '@mui/material/styles';
import { Provider } from 'react-redux';
import { createStore } from 'redux';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { appendElement, pressShortcut } from 'core/testHelpers/pressShortcut';
import BpmnAi from 'components/BpmnAi';

vi.mock('react-translate', () => ({ useTranslate: () => (key: string) => key }));
vi.mock('core/helpers/configLoader', () => ({
  getConfig: () => ({ bpmnAi: true, application: { environment: 'development' } })
}));
vi.mock('actions/bpmnAi', () => {
  const thunk = () => async () => [];
  return {
    getAiChatHistory: thunk,
    getAiPrompts: thunk,
    getGreetingMessage: thunk,
    getHotActionPrompts: () => thunk(),
    sendAiAnomaliesAnalyze: thunk,
    sendExternalCommand: () => ({ type: 'externalCommand' }),
    deleteCodeGenerationChatHistory: thunk,
    deleteAssistantChatHistory: thunk,
    getAiBuilderHistory: thunk,
    getBuilderSessionId: thunk
  };
});

const onToggleSplit = vi.fn();
const Assistant = BpmnAi as unknown as React.ComponentType<Record<string, unknown>>;

const mountAssistant = () =>
  render(
    <Provider store={createStore(() => ({ auth: { info: {} } }))}>
      <ThemeProvider theme={createTheme()}>
        <Assistant onToggleSplit={onToggleSplit} />
      </ThemeProvider>
    </Provider>
  );

describe('BpmnAi shortcuts', () => {
  beforeEach(() => {
    onToggleSplit.mockReset();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('toggles the assistant on ctrl+l', () => {
    mountAssistant();

    pressShortcut('l', { ctrl: true });

    expect(onToggleSplit).toHaveBeenCalledTimes(1);
  });

  it('focuses the prompt field on /', () => {
    const { container } = mountAssistant();

    pressShortcut('/');

    expect(container.ownerDocument.activeElement).toBe(container.querySelector('textarea'));
  });

  it('leaves focus alone when / is typed into another input', () => {
    mountAssistant();
    const input = appendElement('input', 'text');
    input.focus();

    pressShortcut('/', {}, input);

    expect(document.activeElement).toBe(input);
  });

  it('ignores ctrl+l while a checkbox is focused', () => {
    mountAssistant();

    pressShortcut('l', { ctrl: true }, appendElement('input', 'checkbox'));

    expect(onToggleSplit).not.toHaveBeenCalled();
  });

  it('leaves focus alone when / is pressed on a checkbox', () => {
    mountAssistant();
    const checkbox = appendElement('input', 'checkbox');
    checkbox.focus();

    pressShortcut('/', {}, checkbox);

    expect(document.activeElement).toBe(checkbox);
  });

  it('stops listening after unmount', () => {
    mountAssistant().unmount();

    pressShortcut('l', { ctrl: true });

    expect(onToggleSplit).not.toHaveBeenCalled();
  });
});
