import React from 'react';
import { fireEvent, screen } from '@testing-library/react';
import { TranslatorProvider } from 'react-translate';
import { afterEach, describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
// Relative paths: admin-front resolves `translation/uk-UA` to its own file
import enGB from '../../../../../../translation/en-GB';
import ukUA from '../../../../../../translation/uk-UA';
import { AddPageListItem } from './AddPageListItem';
import { Editable } from './Editable';
import { SortableField } from './SortableField';

vi.mock('components/JsonSchema/elements', () => ({ default: {} }));

const renderIn = (texts: object, ui: React.ReactElement) =>
  renderWithTheme(<TranslatorProvider translations={texts as never}>{ui}</TranslatorProvider>);

const addPage = (texts: object, buttonName: string) => {
  const onChange = vi.fn();
  renderIn(
    texts,
    <AddPageListItem
      schema={{ type: 'object', properties: {} }}
      onChange={onChange}
      setCurrentPage={vi.fn()}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: buttonName }));
  return Object.values(onChange.mock.calls[0][0].properties);
};

describe('form editor texts', () => {
  afterEach(() => vi.restoreAllMocks());

  it('translates the card that adds a page', () => {
    addPage(ukUA, 'Додати сторінку');

    expect(screen.getByText('Додати нову сторінку')).toBeTruthy();
    expect(screen.getByText('Натисніть, щоб додати нову сторінку')).toBeTruthy();
  });

  it.each([
    ['English', enGB, 'Add Page', 'New Page'],
    ['Ukrainian', ukUA, 'Додати сторінку', 'Нова сторінка']
  ])('describes a new page in %s', (_language, texts, buttonName, description) => {
    expect(addPage(texts, buttonName)).toEqual([expect.objectContaining({ description })]);
  });

  it('names a page without a name', () => {
    renderIn(ukUA, <Editable />);

    expect(screen.getByRole('heading').textContent).toBe('Сторінка без назви');
  });

  it('translates the hidden, read-only and missing control marks', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    renderIn(
      ukUA,
      <SortableField
        id="field"
        index={0}
        value={{ type: 'string', hidden: true, readOnly: true }}
      />
    );

    expect(screen.getByText('Приховано')).toBeTruthy();
    expect(screen.getByText('Лише читання')).toBeTruthy();
    expect(screen.getByText(/^Не знайдено елемент форми для компонента: \S+$/)).toBeTruthy();
  });
});
