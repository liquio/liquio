import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as api from 'services/api';
import { getQueryLangParam } from 'actions/auth';
import { getConfig } from 'core/helpers/configLoader';
import { getGreetingMessage } from './bpmnAi';

vi.mock('services/api', () => ({ get: vi.fn(async () => undefined) }));
vi.mock('actions/auth', () => ({ getQueryLangParam: vi.fn() }));
vi.mock('core/helpers/configLoader', () => ({ getConfig: vi.fn() }));

const sentLanguage = async () => {
  await getGreetingMessage()(vi.fn());
  const options = vi.mocked(api.get).mock.calls[0][4] as { headers: Record<string, string> };
  return options.headers['x-custom-lang'];
};

describe('x-custom-lang of the AI requests', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    [null, undefined, 'en'],
    [null, 'en', 'en'],
    [null, 'en-GB', 'en'],
    [null, 'uk', 'ua'],
    [null, 'uk-UA', 'ua'],
    [null, 'ua', 'ua'],
    [null, 'de', 'de'],
    [null, 'fr-FR', 'fr'],
    [null, 'eng', 'en'],
    [null, 'ukr', 'en'],
    ['uk', 'en', 'ua'],
    ['nl', undefined, 'nl']
  ])('chosen %s and configured %s gives %s', async (chosen, configured, expected) => {
    vi.mocked(getQueryLangParam).mockReturnValue(chosen);
    vi.mocked(getConfig).mockReturnValue({ defaultLanguage: configured } as never);

    expect(await sentLanguage()).toBe(expected);
  });
});
