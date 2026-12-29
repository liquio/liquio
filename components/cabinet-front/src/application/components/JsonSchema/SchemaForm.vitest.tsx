import React from 'react';
import { act, screen } from '@testing-library/react';
import { Provider, useSelector } from 'react-redux';
import { TranslatorProvider } from 'react-translate';
import { applyMiddleware, combineReducers, createStore } from 'redux';
import { thunk } from 'redux-thunk';
import { describe, expect, it, vi } from 'vitest';

import renderWithTheme from 'core/testHelpers/renderWithTheme';
import enGB from 'translation/en-GB';
import elements from 'components/JsonSchema/elements';
import ArrayElement from 'core/components/JsonSchema/elements/ArrayElement';
import Address from 'core/components/JsonSchema/elements/Address';
import CheckboxGroup from 'core/components/JsonSchema/elements/CheckboxGroup';
import FormGroup from 'core/components/JsonSchema/elements/FormGroup';
import ObjectElement from 'core/components/JsonSchema/elements/ObjectElement';
import app from 'application/reducers/app';
import documentTemplate from 'application/reducers/documentTemplate';
import SchemaForm from './SchemaForm';

vi.mock('helpers/configLoader', () => ({
  getConfig: () => ({ application: {} }),
  loadConfig: async () => ({})
}));
vi.mock('theme', () => ({ default: {} }));
vi.mock('store', () => ({
  default: { getState: () => ({ auth: { info: {} } }), dispatch: vi.fn(), subscribe: vi.fn() },
  history: {}
}));
// The text inputs and register selects are stand-ins that show only the path and the description.
// Filled below: the elements import the form, which imports this registry
vi.mock('components/JsonSchema/elements', () => ({ default: {} }));

const Field = ({ path, hidden, description }: Record<string, unknown>) =>
  hidden ? null : (
    <input
      aria-label={(path as string[]).join('.')}
      data-description={description as string | undefined}
    />
  );

Object.assign(elements, {
  Address,
  ArrayElement,
  CheckboxGroup,
  FormGroup,
  ObjectElement,
  Register: Field,
  StringElement: Field
});

const address = { control: 'address', recordsTree: false, description: 'Address' };
const fields = ['region', 'district', 'city', 'street', 'building', 'isPrivateHouse', 'apt'];

const newStore = (properties: Record<string, unknown>) => {
  const template = {
    id: 1,
    jsonSchema: {
      properties: { step: { type: 'object', description: 'Step', properties } }
    }
  };
  const store = createStore(
    combineReducers({ app, documentTemplate, auth: (state = { info: {} }) => state }),
    applyMiddleware(thunk)
  );
  store.dispatch({ type: 'LOAD_DOCUMENT_TEMPLATE_SUCCESS', payload: template });
  return store;
};

type Store = ReturnType<typeof newStore>;
type Template = {
  id: number;
  jsonSchema: {
    properties: { step: { properties: Record<string, Record<string, unknown>> } };
  };
};

// District and city appear only once the region and the district are chosen
const chosen = Object.fromEntries(
  [
    ['region', 'district'],
    ['homeRegion', 'homeDistrict'],
    ['workRegion', 'workDistrict']
  ].flatMap((keys) => keys.map((key) => [key, { atuId: 1 }]))
);

const Step = () => {
  const template = useSelector(
    (state: ReturnType<Store['getState']>) => state.documentTemplate.actual[1] as never
  ) as Template;
  const schema = template.jsonSchema.properties.step;

  return (
    <SchemaForm
      schema={schema}
      parentSchema={schema}
      template={template}
      actions={{ setValues: vi.fn(), setBusy: vi.fn() }}
      rootDocument={{ data: { step: chosen } }}
      originDocument={{ data: { step: chosen } }}
      taskId="task"
      value={chosen}
      steps={['step']}
      activeStep={0}
      stepName="step"
      onChange={vi.fn()}
    />
  );
};

const open = async (store: Store) => {
  await act(async () => {
    renderWithTheme(
      <Provider store={store}>
        <TranslatorProvider translations={enGB as never}>
          <Step />
        </TranslatorProvider>
      </Provider>
    );
  });
};

const loadTexts = (store: Store) =>
  act(async () => {
    store.dispatch({
      type: 'GET_LOCALIZATION_TEXT_SUCCESS',
      payload: [{ key: 'LANG_NOTE', localizationLanguageCode: 'en', value: 'Loaded note' }]
    });
  });

const textbox = (name: string) => screen.queryByRole('textbox', { name });

const expectAllFields = (store: Store, prefix: (field: string) => string) => {
  const template = store.getState().documentTemplate.actual[1] as unknown as Template;
  expect(Object.keys(template.jsonSchema.properties.step.properties)).toEqual(
    expect.arrayContaining(fields.map(prefix))
  );
  for (const name of ['region', 'district', 'city']) {
    expect(textbox(prefix(name))).toBeInTheDocument();
  }
  for (const [name, part] of [
    ['street', 'streetName'],
    ['building', 'building'],
    ['apt', 'apt']
  ]) {
    const [field, nested] = [prefix(name), prefix(part)];
    expect(textbox(`${field}.${part}`) || textbox(`${field}.${nested}`)).toBeInTheDocument();
  }
};

const capitalized = (name: string) => name[0].toUpperCase() + name.slice(1);

describe('cabinet SchemaForm with separate address registers', () => {
  it.each([
    ['one address', ['home'], [(field: string) => field]],
    [
      'two addresses',
      ['home', 'work'],
      [
        (field: string) => 'home' + capitalized(field),
        (field: string) => 'work' + capitalized(field)
      ]
    ]
  ])('shows all fields of %s, also after the texts arrive', async (_case, names, prefixes) => {
    const store = newStore({
      ...Object.fromEntries(names.map((name) => [name, { ...address }])),
      note: { type: 'string', description: 'LANG_NOTE' }
    });
    await open(store);

    prefixes.forEach((prefix) => expectAllFields(store, prefix));
    expect(screen.getAllByRole('checkbox')).toHaveLength(names.length);

    await loadTexts(store);

    expect(textbox('note')).toHaveAttribute('data-description', 'Loaded note');
    prefixes.forEach((prefix) => expectAllFields(store, prefix));
    expect(screen.getAllByRole('checkbox')).toHaveLength(names.length);
  });
});
