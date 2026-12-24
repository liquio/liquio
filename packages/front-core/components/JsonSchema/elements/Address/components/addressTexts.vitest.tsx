import React from 'react';
import { render } from '@testing-library/react';
import { Provider } from 'react-redux';
import { TranslatorProvider } from 'react-translate';
import { createStore } from 'redux';
import { describe, expect, it, vi } from 'vitest';
import enGB from '../../../../../translation/en-GB';
import RecordsTreeAddress from './recordsTree';

vi.mock('theme', () => ({ default: {} }));
vi.mock('actions/registry', () => ({
  requestRegisterKeyRecords: vi.fn(),
  requestRegisterKeyRecordsFilter: vi.fn()
}));
vi.mock('components/JsonSchema', () => ({
  SchemaForm: () => null,
  handleChangeAdapter: () => () => undefined
}));
vi.mock('components/Select', () => ({ default: () => null }));
vi.mock('components/JsonSchema/components/ElementContainer', () => ({
  default: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>
}));

const renderInEnglish = (element: React.ReactElement) =>
  render(
    <Provider store={createStore(() => ({}))}>
      <TranslatorProvider translations={enGB as never}>{element}</TranslatorProvider>
    </Provider>
  );

const newTemplate = () => ({
  jsonSchema: {
    properties: {
      step: { properties: { home: { control: 'address' } } as Record<string, unknown> }
    }
  }
});

describe('address form in English', () => {
  it('puts English texts into the records tree schema', () => {
    const template = newTemplate();

    renderInEnglish(
      <RecordsTreeAddress
        template={template}
        schema={{ control: 'address' }}
        stepName="step"
        name="home"
        path={['home']}
        rootDocument={{ data: {} }}
        taskId="task"
        actions={{}}
        onChange={vi.fn()}
      />
    );

    expect(template.jsonSchema.properties.step.properties.home).toMatchObject({
      control: 'address',
      properties: { building: { description: 'Building' } }
    });
  });
});
