import React, { useEffect } from 'react';
import { TranslatorProvider } from 'react-translate';
import { Provider } from 'react-redux';
import { createStore } from 'redux';
import { describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
// `translation/uk-UA` is admin-front's own file, which does not extend these namespaces
import ukUA from 'core/translation/uk-UA';
import { CodeEditor } from 'components/JsonSchema/editor/editors/CodeEditor';

const addAction = vi.hoisted(() => vi.fn());

vi.mock('core/helpers/configLoader', () => ({ getConfig: () => ({ application: {} }) }));
vi.mock('components/UserSettings', () => ({
  UserSettingsButton: ({ schema }: { schema: unknown }) => <pre>{JSON.stringify(schema)}</pre>
}));
vi.mock('components/Editor', () => ({
  default: function Editor({ onMount }: { onMount: (editor: unknown, monaco: unknown) => void }) {
    useEffect(() => {
      onMount(
        { addAction, getAction: () => null, onDidChangeCursorPosition: () => ({ dispose() {} }) },
        {}
      );
    }, []);
    return null;
  }
}));
vi.mock('components/BpmnAi', () => ({ default: () => null }));
vi.mock('components/CodeEditDialog/FunctionEditor', () => ({ default: () => null }));
vi.mock('components/Editor/hooks/useControlDictionaryProvider', () => ({
  useControlDictionaryProvider: () => ({ setEditorInstance: () => {} })
}));
vi.mock('components/JsonSchema/editor/editors/CodeEditor/hooks/useSelectionMonacoEditor', () => ({
  default: () => ({})
}));
vi.mock('application/actions/bpmnAi', () => ({ generateTechSpecBySchema: vi.fn() }));

describe('CodeEditor', () => {
  it('builds the editor settings in the chosen language', () => {
    const { container } = renderWithTheme(
      <TranslatorProvider translations={ukUA as never}>
        <CodeEditor.Settings />
      </TranslatorProvider>
    );

    expect(container.textContent).toContain('Тема оформлення');
  });

  it('translates the menu item for the technical specification', () => {
    renderWithTheme(
      <TranslatorProvider translations={ukUA as never}>
        <Provider store={createStore(() => ({}))}>
          <CodeEditor />
        </Provider>
      </TranslatorProvider>
    );

    expect(addAction).toHaveBeenCalledWith(
      expect.objectContaining({ label: 'Згенерувати технічну специфікацію за JSON-схемою' })
    );
  });
});
