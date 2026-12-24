// @ts-expect-error the module has no type declarations
import createTranslator from 'react-translate/lib/createTranslator';
import { describe, expect, it, vi } from 'vitest';

import enGB from 'translation/en-GB';
import ukUA from 'translation/uk-UA';
import TaskPage from 'modules/tasks/pages/Task';

vi.mock('store', () => ({
  default: { getState: vi.fn(), dispatch: vi.fn(), subscribe: vi.fn() },
  history: { push: vi.fn(), replace: vi.fn(), listen: vi.fn() }
}));
vi.mock('helpers/configLoader', () => ({ getConfig: () => ({ application: {} }), loadConfig: vi.fn() }));
vi.mock('helpers/indexedDB', () => ({ default: {} }));
vi.mock('react-redux', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  connect: () => (component: unknown) => component
}));
vi.mock('react-translate', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  translate: () => (component: unknown) => component
}));

interface Page {
  init: (props: unknown) => Promise<void>;
  setState: (state: { error?: Error }) => void;
  state: { error: Error | null };
  componentGetTitle: () => string;
}

const loadFailing = async (texts: typeof enGB | typeof ukUA, message: string) => {
  const props = {
    t: createTranslator(texts)('TaskPage'),
    taskId: 'task-1',
    tasks: {},
    origins: {},
    templates: {},
    authInfo: {},
    actions: {
      loadTask: vi.fn().mockResolvedValue(new Error(message)),
      getExternalReaderCaptchaList: vi.fn()
    }
  };
  const Component = TaskPage as unknown as new (value: unknown) => Page;
  const page = new Component(props);
  page.setState = (state) => Object.assign(page.state, state);

  await page.init(props);

  return { shown: page.state.error?.message, title: page.componentGetTitle() };
};

describe('task that cannot be loaded', () => {
  it.each([
    ['English', enGB, 'You do not have access to this request.'],
    ['Ukrainian', ukUA, 'Ви не маєте доступу до цієї заяви']
  ])('shows the translation of a known message in %s', async (_language, texts, expected) => {
    const result = await loadFailing(texts, 'User doesn’t have any access to task.');

    expect(result).toEqual({ shown: expected, title: expected });
  });

  it.each([
    ['English', enGB],
    ['Ukrainian', ukUA]
  ])('shows the general text for an unknown message in %s', async (_language, texts) => {
    const result = await loadFailing(texts, 'Something broke');
    const expected = texts.TaskPage.ErrorLoadingTasks;

    expect(result).toEqual({ shown: expected, title: expected });
  });
});
