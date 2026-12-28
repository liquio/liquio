import React from 'react';
import { screen } from '@testing-library/react';
import { TranslatorProvider } from 'react-translate';
import { afterEach, describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'testHelpers/renderWithTheme';
import enGB from 'translation/en-GB';
import ukUA from 'translation/uk-UA';
import PdfDocument from '.';

vi.mock('helpers/configLoader', () => ({ getConfig: () => ({}) }));
vi.mock('print-js', () => ({ default: vi.fn() }));
vi.mock('react-pdf', async () => {
  const { useEffect } = await import('react');
  return {
    pdfjs: { version: '0', GlobalWorkerOptions: {} },
    Document: ({
      children,
      onLoadSuccess
    }: {
      children?: React.ReactNode;
      onLoadSuccess: (pdf: { numPages: number }) => void;
    }) => {
      useEffect(() => onLoadSuccess({ numPages: 3 }), [onLoadSuccess]);
      return <div>{children}</div>;
    },
    Page: () => null
  };
});

const desktopWidth = window.innerWidth;

afterEach(() => {
  window.innerWidth = desktopWidth;
});

describe('PdfDocument page counter', () => {
  it.each([
    ['English', enGB, '1 of 3'],
    ['Ukrainian', ukUA, '1 з 3']
  ])('is shown in %s on mobile', async (_language, texts, counter) => {
    window.innerWidth = 500;

    renderWithTheme(
      <TranslatorProvider translations={texts as never}>
        <PdfDocument file="file.pdf" />
      </TranslatorProvider>
    );

    expect(await screen.findByText(counter)).toBeInTheDocument();
  });
});
