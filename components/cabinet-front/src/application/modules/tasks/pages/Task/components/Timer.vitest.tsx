import React from 'react';
import moment from 'moment';
import { screen } from '@testing-library/react';
import { TranslatorProvider } from 'react-translate';
import { describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
import enGB from 'translation/en-GB';
import ukUA from 'translation/uk-UA';
import Timer from './Timer';

vi.mock('helpers/waitForAction', () => ({
  default: { addAction: vi.fn(), removeAction: vi.fn() }
}));

describe('task timer labels', () => {
  it.each([
    ['English', enGB, ['Hours', 'Minutes', 'Seconds']],
    ['Ukrainian', ukUA, ['Години', 'Хвилини', 'Секунди']]
  ])('are shown in %s', (_language, texts, labels) => {
    const timerValueDate = moment().add(1, 'hour').toISOString();

    renderWithTheme(
      <TranslatorProvider translations={texts}>
        <Timer
          task={{ document: { data: {} } }}
          jsonSchema={{
            taskTimer: `() => ({ timer: true, timerValueDate: '${timerValueDate}' })`
          }}
          activeStep={0}
          actions={{ handleChange: vi.fn() }}
        />
      </TranslatorProvider>
    );

    for (const label of labels) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });
});
