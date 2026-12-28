import React from 'react';
import { screen } from '@testing-library/react';
import { TranslatorProvider } from 'react-translate';
import { describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'testHelpers/renderWithTheme';
import enGB from 'translation/en-GB';
import ukUA from 'translation/uk-UA';
import Popup from '.';

vi.mock('components/JsonSchema/elements/Popup/components/Wrapper', () => ({ default: () => null }));
vi.mock('components/JsonSchema/elements/Popup/components/Dialog', () => ({ default: () => null }));
vi.mock('components/JsonSchema/components/ElementContainer', () => ({
  default: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
}));

const AddButton = Popup as unknown as React.ComponentType<Record<string, unknown>>;

const renderButton = (texts: unknown, addItemText?: string) =>
  renderWithTheme(
    <TranslatorProvider translations={texts as never}>
      <AddButton isAddButton={true} path={['popup']} addItemText={addItemText} />
    </TranslatorProvider>
  );

describe('Popup add button', () => {
  it.each([
    ['English', enGB, 'Open'],
    ['Ukrainian', ukUA, 'Відкрити']
  ])('has a default text in %s', (_language, texts, label) => {
    renderButton(texts);

    expect(screen.getByRole('button', { name: label })).toHaveTextContent(label);
  });

  it('shows the given text instead of the default', () => {
    renderButton(ukUA, 'Add a car');

    expect(screen.getByRole('button', { name: 'Add a car' })).toHaveTextContent('Add a car');
    expect(screen.queryByText('Відкрити')).not.toBeInTheDocument();
  });
});
