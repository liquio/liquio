import React from 'react';
import { screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { TranslatorProvider } from 'react-translate';
import { createStore } from 'redux';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MultiSelect from 'components/Select';
import RegisterSelect from 'components/JsonSchema/elements/Register/RegisterSelect';
import TreeSelect from 'components/JsonSchema/elements/TreeSelect';
import renderWithTheme from 'core/testHelpers/renderWithTheme';

vi.mock('actions/auth', () => ({ getQueryLangParam: () => 'en' }));
vi.mock('application/actions/task', () => ({ loadTask: vi.fn() }));
vi.mock('application/actions/registry', () => ({
  requestRegisterKeyRecordsFilter: vi.fn(),
  requestRegisterRelatedKeyRecords: vi.fn()
}));
vi.mock('components/JsonSchema', () => ({ ChangeEvent: class {} }));
vi.mock('components/JsonSchema/components/ElementContainer', () => ({
  default: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
}));
vi.mock('components/TreeList', () => ({
  TreeListSelect: ({ items }: { items?: { name: string }[] }) => (
    <output>{items?.map((item) => item.name).join()}</output>
  )
}));

const template = { jsonSchema: { multiLanguage: true } };
const both = JSON.stringify({ EN: 'English', UK: 'Ukrainian' });
const oldOnly = JSON.stringify({ ENG: 'Old', UK: 'Ukrainian' });

const cases = [
  { stringified: both, defaultLang: undefined, label: 'English' },
  { stringified: oldOnly, defaultLang: 'UK', label: 'Ukrainian' },
  { stringified: oldOnly, defaultLang: undefined, label: '' }
];

// jsdom has no canvas; Select measures its text with one
beforeEach(() => {
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: () => ({ measureText: () => ({ width: 0 }) })
  });
});

const renderWithProviders = (element: React.ReactElement, relatedRecords: unknown = {}) =>
  renderWithTheme(
    <Provider store={createStore(() => ({ registry: { relatedRecords } }))}>
      <TranslatorProvider translations={{ locale: 'en' }}>{element}</TranslatorProvider>
    </Provider>
  );

// The components are only partly typed; the cases pass just the props that option labels read
const Select: React.ComponentType<Record<string, unknown>> = MultiSelect;
const Register: React.ComponentType<Record<string, unknown>> = RegisterSelect;
const Tree: React.ComponentType<Record<string, unknown>> = TreeSelect;

describe.each(cases)(
  'multilingual option label "$label"',
  ({ stringified, defaultLang, label }) => {
    it('is used by Select', () => {
      renderWithProviders(
        <Select
          options={[]}
          value={{ stringified }}
          template={template}
          defaultLang={defaultLang}
        />
      );

      expect((screen.getByRole('combobox') as HTMLInputElement).value).toBe(label);
    });

    it('is used by TreeSelect', () => {
      renderWithProviders(
        <Tree
          keyId={1}
          template={template}
          defaultLang={defaultLang}
          originDocument={{}}
          rootDocument={{ data: {} }}
          onChange={vi.fn()}
        />,
        { 1: [{ id: 1, keyId: 1, isRelationId: 1, stringified }] }
      );

      expect(screen.getByRole('status').textContent).toBe(label);
    });

    it('is used by the chips of RegisterSelect', () => {
      const { container } = renderWithProviders(
        <Register
          value={[{ id: 1, stringified }]}
          template={template}
          defaultLang={defaultLang}
          readOnly={true}
          stepName="step"
          path={['field']}
          taskId="task"
          rootDocument={{ data: {} }}
        />
      );

      expect(container.querySelector('.MuiChip-label')?.textContent ?? '').toBe(label);
    });
  }
);
