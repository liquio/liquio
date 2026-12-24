import React from 'react';
import { render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import ReportContainer from './ReportContainer';

const state = vi.hoisted(() => ({ language: null as string | null }));

vi.mock('actions/auth', () => ({ getQueryLangParam: () => state.language }));
vi.mock('helpers/configLoader', () => ({ getConfig: () => ({}) }));
vi.mock('helpers/scriptLoader', () => ({
  default: () => Promise.resolve(),
  cssLoader: () => Promise.resolve()
}));
vi.mock('components/StimulSoft/localization/uk.xml', () => ({ default: 'uk.xml' }));

const stubStimulsoft = () => {
  const localization = { addLocalizationFile: vi.fn(), cultureName: '' };
  vi.stubGlobal('Stimulsoft', {
    Base: { Localization: { StiLocalization: localization }, StiLicense: {} }
  });
  return localization;
};

const open = async (language: string) => {
  state.language = language;
  const localization = stubStimulsoft();
  const init = vi.fn();
  render(<ReportContainer init={init} />);
  await waitFor(() => expect(init).toHaveBeenCalled());
  return localization;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ReportContainer language', () => {
  it('loads the Ukrainian file for Ukrainian', async () => {
    const localization = await open('uk');

    expect(localization.addLocalizationFile).toHaveBeenCalledWith('uk.xml', false, 'uk');
    expect(localization.cultureName).toBe('uk');
  });

  it.each(['en', 'de', 'fr', 'nl', 'es'])('uses the built-in English for %s', async (language) => {
    const localization = await open(language);

    expect(localization.addLocalizationFile).not.toHaveBeenCalled();
    expect(localization.cultureName).toBe('en');
  });
});
