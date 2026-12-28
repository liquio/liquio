import React from 'react';
import { TranslatorProvider } from 'react-translate';
import { screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { createStore } from 'redux';
import { describe, expect, it, vi } from 'vitest';
import renderWithTheme from 'core/testHelpers/renderWithTheme';
import enGB from 'core/translation/en-GB';
import ukUA from 'application/translation/uk-UA';
import Toolbar from './WorkflowTagsTableToolbar';

vi.mock('components/JsonSchema/elements/StringElement', () => ({ default: () => null }));
vi.mock('application/actions/tags', () => ({
  createTag: vi.fn(),
  updateTag: vi.fn(),
  deleteTag: vi.fn(),
  getTagList: vi.fn()
}));

describe('tag preview', () => {
  it.each([
    ['en', 'Tag text'],
    ['uk', 'Текст тегу']
  ] as const)('is translated in %s', (language, expected) => {
    renderWithTheme(
      <TranslatorProvider translations={language === 'en' ? enGB : ukUA}>
        <Provider store={createStore(() => ({}))}>
          <Toolbar selectedRow={{}} setSelectedRow={vi.fn()} setWorkflowTags={vi.fn()} />
        </Provider>
      </TranslatorProvider>
    );

    expect(screen.getAllByText(expected)).toHaveLength(9);
  });
});
