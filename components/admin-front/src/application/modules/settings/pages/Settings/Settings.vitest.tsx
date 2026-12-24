import React from 'react';
import { TranslatorProvider } from 'react-translate';
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import renderWithTheme from 'core/testHelpers/renderWithTheme';
import enGB from 'core/translation/en-GB';
import ukUA from 'application/translation/uk-UA';
import Settings from './index';

vi.mock('layouts/LeftSidebar', () => ({
  default: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  Content: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
}));

describe('Settings page texts', () => {
  it.each([
    ['en', 'Load settings from a file', 'Save settings to a file'],
    ['uk', 'Завантажити налаштування з файлу', 'Зберегти налаштування у файл']
  ] as const)('are translated in %s', (language, importText, exportText) => {
    renderWithTheme(
      <TranslatorProvider translations={language === 'en' ? enGB : ukUA}>
        <Settings title="Settings" />
      </TranslatorProvider>
    );

    expect(screen.getByText(importText)).toBeInTheDocument();
    expect(screen.getByText(exportText)).toBeInTheDocument();
  });
});
