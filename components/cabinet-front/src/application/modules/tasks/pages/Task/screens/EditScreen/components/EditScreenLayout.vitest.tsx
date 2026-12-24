import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import EditScreenLayout from 'modules/tasks/pages/Task/screens/EditScreen/components/EditScreenLayout';
import renderWithTheme from 'testHelpers/renderWithTheme';

const { config } = vi.hoisted(() => ({ config: {} as { multiLanguage?: boolean } }));

vi.mock('config', () => ({ default: config }));
vi.mock('helpers/configLoader', () => ({
  getConfig: () => ({ application: {} }),
  loadConfig: vi.fn()
}));
vi.mock('core/helpers/configLoader', () => ({
  getConfig: () => ({ application: {} }),
  loadConfig: vi.fn()
}));
vi.mock('react-translate', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  translate: () => (component: unknown) => component
}));
vi.mock('hooks/useAuth', () => ({ useAuth: () => ({ info: {} }) }));
vi.mock('layouts/LeftSidebar', () => ({ DrawerContent: () => null, Content: () => null }));
vi.mock('components/JsonSchema', () => ({
  EJVError: () => null,
  SchemaForm: () => null,
  SchemaStepper: () => null
}));
vi.mock('modules/tasks/pages/Task/screens/EditScreen/components/Actions', () => ({
  default: () => null
}));
vi.mock('modules/tasks/pages/Task/screens/EditScreen/components/ImportActions', () => ({
  default: () => null
}));
vi.mock('modules/tasks/pages/Task/components/TaskDetails', () => ({ default: () => null }));
vi.mock('modules/tasks/pages/Task/components/StoreEventError', () => ({ default: () => null }));
vi.mock('modules/tasks/pages/Task/components/Timer', () => ({ default: () => null }));

type DocumentData = Record<string, unknown>;

const Layout = EditScreenLayout as unknown as React.ComponentType<Record<string, unknown>>;

// Applies every change to the document as the task page does, so the effect runs again.
const renderForm = ({ multiLanguage = true, data = {} as DocumentData } = {}) => {
  const handleChange = vi.fn();
  const documentData = { current: data };

  const Form = () => {
    const [document, setDocument] = React.useState({ data });
    const actions = React.useMemo(
      () => ({
        handleChange: (name: string, value: unknown) => {
          handleChange(name, value);
          setDocument((previous) => {
            documentData.current = { ...previous.data, [name]: value };
            return { data: documentData.current };
          });
        }
      }),
      []
    );

    return (
      <Layout
        task={{ document, meta: {} }}
        template={{ jsonSchema: { multiLanguage, properties: { s1: {} } } }}
        stepName="s1"
        steps={['s1']}
        actions={actions}
        classes={{}}
        extReaderMessages={{}}
        origin={{}}
        computedMatch={{ params: {} }}
        validationPageErrors={[]}
        handleChange={vi.fn()}
        handleStore={vi.fn()}
        t={(key: string) => key}
      />
    );
  };

  renderWithTheme(<Form />);

  return { handleChange, documentData };
};

describe('EditScreenLayout document language', () => {
  beforeEach(() => {
    localStorage.clear();
    delete config.multiLanguage;
  });

  it('saves English as EN and en', () => {
    localStorage.setItem('lang', 'en');

    const { documentData } = renderForm();

    expect(documentData.current).toEqual({ lang: 'EN', languageCode: 'en' });
  });

  it.each([
    ['uk', 'UK', 'uk'],
    ['ua', 'UK', 'uk'],
    ['de', 'DE', 'de']
  ])('saves the stored language %s as %s and %s', (stored, lang, languageCode) => {
    localStorage.setItem('lang', stored);

    const { documentData } = renderForm();

    expect(documentData.current).toEqual({ lang, languageCode });
  });

  it('replaces the language of a draft once', () => {
    localStorage.setItem('lang', 'en');

    const { handleChange, documentData } = renderForm({
      data: { lang: 'DE', languageCode: 'de' }
    });

    expect(documentData.current).toEqual({ lang: 'EN', languageCode: 'en' });
    expect(handleChange.mock.calls).toEqual([
      ['lang', 'EN'],
      ['languageCode', 'en']
    ]);
  });

  it.each([true, false])(
    'saves EN and en without a chosen language when config multiLanguage is %s',
    (multiLanguage) => {
      config.multiLanguage = multiLanguage;

      const { documentData } = renderForm();

      expect(documentData.current).toEqual({ lang: 'EN', languageCode: 'en' });
    }
  );

  it('writes no language in a form without multiLanguage', () => {
    const { handleChange } = renderForm({ multiLanguage: false });

    expect(handleChange).not.toHaveBeenCalled();
  });
});
