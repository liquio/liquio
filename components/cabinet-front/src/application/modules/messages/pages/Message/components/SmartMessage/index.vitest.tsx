import React from 'react';
import { render } from '@testing-library/react';
import { TranslatorProvider } from 'react-translate';
import { describe, expect, it, vi } from 'vitest';

import enGB from 'translation/en-GB';
import ukUA from 'translation/uk-UA';
import SmartMessage from '.';

vi.mock('modules/messages/components/EncryptedMessage', () => ({ default: () => null }));
vi.mock('./tokens/NameToken/widgets', () => ({ default: {} }));

describe('unknown parts of a message', () => {
  it.each([
    ['English', enGB, 'Unknown widget: <b>x</b>', 'Unknown token: &'],
    ['Ukrainian', ukUA, 'Невідомий віджет: <b>x</b>', 'Невідомий токен: &']
  ])('are named as text in %s', (_language, texts, widget, token) => {
    const { container } = render(
      <TranslatorProvider translations={texts}>
        <SmartMessage template="{{<b>x</b>=1}}{{&value}}" />
      </TranslatorProvider>
    );

    expect([...container.children].map((child) => child.textContent)).toEqual([widget, token]);
    expect(container.querySelector('b')).toBeNull();
  });
});
