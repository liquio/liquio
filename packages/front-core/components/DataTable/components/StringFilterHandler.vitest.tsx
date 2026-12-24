import React from 'react';
import { screen } from '@testing-library/react';
import { TranslatorProvider } from 'react-translate';
import { describe, expect, it } from 'vitest';

import renderWithTheme from 'testHelpers/renderWithTheme';
import enGB from 'translation/en-GB';
import ukUA from 'translation/uk-UA';
import StringFilterHandler from './StringFilterHandler';

const renderFilter = (texts: unknown, props: Record<string, unknown>) => {
  // the filter draws its input through `renderHandler`, which the data table calls
  const Handler = StringFilterHandler;
  return renderWithTheme(
    <TranslatorProvider translations={texts as never}>
      <Handler {...props} />
    </TranslatorProvider>
  );
};

describe('StringFilterHandler regular expression search', () => {
  it.each([
    ['English', enGB, 'Searching regular expression'],
    ['Ukrainian', ukUA, ukUA.StringFilterHandler.SearchRegular]
  ])('is offered in %s when the option is set', (_language, texts, label) => {
    renderFilter(texts, { name: 'Process', searchRegexOption: true });

    expect(screen.getByRole('checkbox', { name: label })).toBeInTheDocument();
  });

  it.each(['Process', 'Код процесу'])('is hidden without the option for %s', (name) => {
    renderFilter(ukUA, { name });

    expect(screen.getByRole('textbox')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});
