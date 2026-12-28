import React from 'react';
import { ThemeProvider } from '@mui/styles';
import { createTheme } from '@mui/material/styles';
import { render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { TranslatorProvider } from 'react-translate';
import { createStore } from 'redux';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import BpmnAi from 'components/BpmnAi';
import deDE from 'core/translation/de-DE';
import enGB from 'core/translation/en-GB';
import frFR from 'core/translation/fr-FR';
import nlNL from 'core/translation/nl-NL';
import ukUA from 'core/translation/uk-UA';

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

const Assistant = BpmnAi as unknown as React.ComponentType<Record<string, unknown>>;

describe('BpmnAi tabs', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['en-GB', enGB, 'Assistant', 'Builder'],
    ['uk-UA', ukUA, 'Асистент', 'Конструктор'],
    ['de-DE', deDE, 'Assistent', 'Builder'],
    ['fr-FR', frFR, 'Assistant', 'Constructeur'],
    ['nl-NL', nlNL, 'Assistent', 'Builder']
  ])('labels the tabs in %s', (_language, texts, assistant, builder) => {
    render(
      <TranslatorProvider translations={texts as never}>
        <Provider store={createStore(() => ({ auth: { info: {} } }))}>
          <ThemeProvider theme={createTheme()}>
            <Assistant open={true} />
          </ThemeProvider>
        </Provider>
      </TranslatorProvider>
    );

    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([assistant, builder]);
  });
});
