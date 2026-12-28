import React from 'react';
import { TranslatorProvider } from 'react-translate';
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import renderWithTheme from 'core/testHelpers/renderWithTheme';
import enGB from 'core/translation/en-GB';
import dataTableSettings from './variables/dataTableSettings';

vi.mock('core/helpers/configLoader', () => ({ getConfig: () => ({ application: { environment: 'test' } }), loadConfig: async () => ({}) }));

describe('process code filter', () => {
  it.each([true, false])('offers the regular expression search (searching by code: %s)', (searchByCode) => {
    const { filterHandlers } = dataTableSettings({
      t: (key: string) => key,
      actions: {},
      search: searchByCode ? 'code:1' : '',
      SEARCH_KEYS: [],
      userUnits: [],
      workflows: [],
      tags: [],
      tagsRef: { current: {} },
      moreTagsRef: { current: {} }
    } as never);
    const { search } = filterHandlers as Record<string, (props: object) => React.ReactElement>;

    renderWithTheme(
      <TranslatorProvider translations={enGB}>
        <>{search({})}</>
      </TranslatorProvider>
    );

    expect(screen.getByRole('checkbox', { name: 'Searching regular expression' })).toBeInTheDocument();
  });
});
