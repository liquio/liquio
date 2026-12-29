import React from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { Provider, useSelector } from 'react-redux';
import { TranslatorProvider } from 'react-translate';
import objectPath from 'object-path';
import { applyMiddleware, combineReducers, createStore } from 'redux';
import { thunk } from 'redux-thunk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import documentTemplate from '../../../../../../../components/cabinet-front/src/application/reducers/documentTemplate';
import renderWithTheme from '../../../../../testHelpers/renderWithTheme';
import enGB from '../../../../../translation/en-GB';
import ChangeEvent from '../../../ChangeEvent';
import validateData from '../../../helpers/validateData';
import SchemaForm from '../../../SchemaForm';
import elements from 'components/JsonSchema/elements';
import ArrayElement from '../../ArrayElement';
import CheckboxGroup from '../../CheckboxGroup';
import FormGroup from '../../FormGroup';
import ObjectElement from '../../ObjectElement';
import RegisterElement from '../../Register';
import Address from '..';

vi.mock('helpers/configLoader', () => ({
  getConfig: () => ({ application: { environment: 'test' } }),
  loadConfig: async () => ({})
}));
vi.mock('detect-browser', () => ({ detect: () => ({ name: 'chrome' }) }));
vi.mock('theme', () => ({ default: {} }));
vi.mock('application/actions/task', () => ({
  deleteDocumentAttach: vi.fn(),
  getPDFDocumentDecoded: vi.fn(),
  loadTask: vi.fn(),
  updateTaskDocumentValues: vi.fn()
}));
// The register controls ask for their lists through these
const { requestRecords, register } = vi.hoisted(() => ({
  requestRecords: vi.fn(),
  register: { real: false }
}));
// The apps export different actions here, so any other one is a no-op
vi.mock('application/actions/registry', () => {
  const request = (keyId: number, options: Record<string, unknown>) => async () => {
    requestRecords(keyId, options);
    return [{ id: 1, stringified: 'one' }];
  };
  const own: Record<string, unknown> = {
    requestRegisterKeyRecords: request,
    requestRegisterKeyRecordsFilter: request
  };
  return new Proxy(own, {
    has: (_target, key) => key !== 'then',
    get: (target, key) =>
      key === 'then' ? undefined : (target[key as string] ?? (() => ({ type: 'noop' })))
  });
});
vi.mock('components/Select', () => ({ default: () => null }));
// Filled below: the elements import the form, which imports this registry
vi.mock('components/JsonSchema/elements', () => ({ default: {} }));

const Field = ({ path, hidden }: { path: string[]; hidden?: boolean }) =>
  hidden ? null : <input aria-label={path.join('.')} />;

Object.assign(elements, {
  ObjectElement,
  ArrayElement,
  FormGroup,
  CheckboxGroup,
  Address,
  // A list with a key asks the register for its records, the records tree does not
  Register: (props: React.ComponentProps<typeof Field> & { keyId?: number }) =>
    register.real && props.keyId ? <RegisterElement {...props} /> : <Field {...props} />,
  StringElement: Field
});

type Data = Record<string, Record<string, unknown>>;
// Far more updates than any form needs: the fields of the address never settle
const MAX_UPDATES = 50;
type Properties = Record<string, Record<string, unknown>>;
type Trigger = { source: string; target: string | string[]; calculate: string };
type Template = {
  id: number;
  jsonSchema: {
    properties: Record<string, { type: string; properties: Properties }>;
    calcTriggers?: Trigger[];
  };
};

const address = (extra: Record<string, unknown> = {}) => ({
  control: 'address',
  recordsTree: false,
  ...extra
});

const newTemplate = (properties: Properties, calcTriggers?: Trigger[]): Template => ({
  id: 1,
  jsonSchema: {
    properties: {
      step: { type: 'object', properties },
      other: { type: 'object', properties: {} }
    },
    ...(calcTriggers ? { calcTriggers } : {})
  }
});

let updates = 0;

// An endless chain of updates would hang the run, so it is cut off and counted
const limitUpdates = () => (next: (action: unknown) => unknown) => (action: unknown) =>
  ++updates > MAX_UPDATES ? action : next(action);

const newStore = (template: Template) => {
  updates = 0;
  const store = createStore(
    combineReducers({
      // The cabinet's reducer is typed for its own actions, not for any action
      documentTemplate: documentTemplate as never,
      auth: (state = { info: {}, userUnits: [] }) => state
    }),
    applyMiddleware(thunk, limitUpdates)
  );
  // The combined reducer takes the `never` actions of the cast above
  store.dispatch({ type: 'LOAD_DOCUMENT_TEMPLATE_SUCCESS', payload: template } as never);
  return store;
};

type Store = ReturnType<typeof newStore>;

// The state is not typed, as the reducer above is cast
const stored = (store: Store) =>
  (store.getState() as unknown as { documentTemplate: { actual: Record<string, Template> } })
    .documentTemplate.actual[1];

const fieldNames = (store: Store) => Object.keys(stored(store).jsonSchema.properties.step.properties);

const setValues = vi.fn(async (data: unknown) => data);
const actions = { setValues };

interface StepProps {
  initialData?: Data;
  isPopup?: boolean;
}

// Like the cabinet: the step schema is rebuilt only when the stored object changes
const Step = ({ initialData = { step: {} }, isPopup }: StepProps) => {
  const template = useSelector(
    (state: { documentTemplate: { actual: Record<string, Template> } }) =>
      state.documentTemplate.actual[1]
  );
  const schema = template.jsonSchema.properties.step;
  const translated = React.useMemo(() => JSON.parse(JSON.stringify(schema)), [schema]);
  const [data, setData] = React.useState(initialData);

  const handleChange = (...args: unknown[]) => {
    const changes = args.pop();
    const value = changes instanceof ChangeEvent ? changes.data : changes;
    setData((current) => {
      const step = JSON.parse(JSON.stringify(current.step));
      objectPath.set(step, args as string[], value);
      return { ...current, step };
    });
  };

  return (
    <>
      <button type="button" onClick={() => setData((d) => ({ ...d, step: { ...d.step, noAddress: true } }))}>
        hide
      </button>
      <button type="button" onClick={() => setData((d) => ({ ...d, step: { ...d.step, noAddress: false } }))}>
        show
      </button>
      <SchemaForm
        schema={translated}
        parentSchema={schema}
        template={template}
        actions={actions}
        rootDocument={{ data }}
        originDocument={{ data }}
        taskId="task"
        value={data.step}
        steps={['step']}
        activeStep={0}
        stepName="step"
        isPopup={isPopup}
        onChange={handleChange}
      />
    </>
  );
};

const ui = (store: Store, props: StepProps = {}) => (
  <Provider store={store}>
    {/* The dictionary is nested by namespace, which the provider's type leaves out */}
    <TranslatorProvider translations={enGB as never}>
      <Step {...props} />
    </TranslatorProvider>
  </Provider>
);

const open = async (store: Store, props: StepProps = {}) => {
  let view!: ReturnType<typeof renderWithTheme>;
  await act(async () => {
    view = renderWithTheme(ui(store, props));
  });
  return view;
};

const shown = (name: string) => screen.queryByRole('textbox', { name });

const flatFields = ['region', 'district', 'city', 'street', 'building', 'isPrivateHouse', 'apt'];
const treeFields = ['ATU', 'street', 'building', 'isPrivateHouse', 'apt'];
const prefixed = (name: string, fields: string[]) =>
  fields.map((field) => name + field[0].toUpperCase() + field.slice(1));

const triggerKeys = (store: Store) =>
  (stored(store).jsonSchema.calcTriggers || []).map(({ source, target }) =>
    JSON.stringify([source, target])
  );

describe('address with separate registers', () => {
  beforeEach(() => {
    setValues.mockClear();
    requestRecords.mockClear();
    register.real = false;
  });

  // The registers ask with delays, so a case ends only when they are quiet, or
  // their late requests are counted in the next one
  afterEach(async () => {
    if (!register.real) return;

    let calls: number;
    do {
      calls = requestRecords.mock.calls.length;
      await act(() => new Promise((resolve) => setTimeout(resolve, 500)));
    } while (requestRecords.mock.calls.length !== calls);
  });

  it('shows the fields of an address without the records tree', async () => {
    const store = newStore(newTemplate({ home: address() }));

    await open(store);

    expect(fieldNames(store)).toEqual([...flatFields, 'home']);
    expect(shown('region')).toBeInTheDocument();
    expect(shown('street.streetName')).toBeInTheDocument();
    expect(shown('building.building')).toBeInTheDocument();
    expect(shown('apt.apt')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /private house/i })).toBeInTheDocument();
  });

  it('shows the fields of an address with the records tree', async () => {
    const store = newStore(newTemplate({ home: address({ recordsTree: true }) }));

    await open(store);

    expect(fieldNames(store)).toEqual([...treeFields, 'home']);
    expect(shown('ATU')).toBeInTheDocument();
    expect(shown('building.building')).toBeInTheDocument();
  });

  it('shows the own fields of each of two addresses', async () => {
    const store = newStore(newTemplate({ home: address(), work: address() }));

    await open(store);

    expect(fieldNames(store)).toEqual([
      ...prefixed('home', flatFields),
      'home',
      ...prefixed('work', flatFields),
      'work'
    ]);
    expect(shown('homeRegion')).toBeInTheDocument();
    expect(shown('workRegion')).toBeInTheDocument();
  });

  it('changes none of the template objects held before', async () => {
    const template = newTemplate({ home: address() });
    const copy = JSON.parse(JSON.stringify(template));
    const step = template.jsonSchema.properties.step;
    const store = newStore(template);

    await open(store);

    const next = stored(store);
    expect(template).toEqual(copy);
    expect(next.jsonSchema).not.toBe(template.jsonSchema);
    expect(next.jsonSchema.properties.step).not.toBe(step);
    expect(next.jsonSchema.properties.other).toBe(template.jsonSchema.properties.other);
  });

  it('leaves the store alone once the fields are there', async () => {
    const store = newStore(newTemplate({ home: address() }));
    const view = await open(store);
    const listener = vi.fn();
    store.subscribe(listener);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'show' }));
    });
    view.unmount();
    await open(store);

    expect(listener).not.toHaveBeenCalled();
  });

  const listTrigger = {
    source: 'step.isPrivateHouse',
    target: ['step.apt.index', 'step.building.index'],
    calculate: '() => undefined'
  };

  it.each([
    ['one address', { home: address() }],
    ['two addresses', { home: address(), work: address() }],
    ['a list as target in the template', { home: address() }, [listTrigger]]
  ])('adds no calculation trigger twice with %s', async (_case, properties, own?: Trigger[]) => {
    const store = newStore(newTemplate(properties, own));
    const view = await open(store);
    const triggers = stored(store).jsonSchema.calcTriggers;
    const keys = triggerKeys(store);
    view.unmount();

    await open(store);

    expect(keys.length).toBeGreaterThan(0);
    expect(new Set(keys).size).toBe(keys.length);
    expect(stored(store).jsonSchema.calcTriggers).toEqual(triggers);
  });

  it('keeps the triggers and fields of the template', async () => {
    const trigger = { source: 'step.a', target: 'step.b', calculate: '(v) => v' };
    const store = newStore(
      newTemplate(
        {
          city: { type: 'string', description: 'replaced' },
          home: address(),
          street: { type: 'string', description: 'own' }
        },
        [trigger]
      )
    );

    await open(store);

    const { properties } = stored(store).jsonSchema.properties.step;
    expect(stored(store).jsonSchema.calcTriggers).toContainEqual(trigger);
    expect(properties.street).toEqual({ type: 'string', description: 'own' });
    expect(properties.city).toMatchObject({ control: 'register' });
  });

  it('shows the fields when the address stops being hidden', async () => {
    const store = newStore(
      newTemplate({
        home: address({
          cleanWhenHidden: true,
          checkHidden: '(value, stepData) => !!stepData?.noAddress'
        })
      })
    );
    await open(store, { initialData: { step: { noAddress: true } } });
    expect(shown('region')).not.toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'show' }));
    });

    expect(shown('region')).toBeInTheDocument();
    expect(setValues).not.toHaveBeenCalled();
  });

  it('removes the values of a hidden address', async () => {
    const store = newStore(
      newTemplate({
        home: address({
          cleanWhenHidden: true,
          checkHidden: '(value, stepData) => !!stepData?.noAddress'
        })
      })
    );
    await open(store, { initialData: { step: { region: { id: 1 }, apt: { apt: '2' } } } });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'hide' }));
    });

    expect(shown('region')).not.toBeInTheDocument();
    expect(setValues).toHaveBeenCalledWith({ step: { noAddress: true } });
  });

  const rows = (properties: Properties) =>
    newTemplate({
      list: { type: 'array', items: { type: 'object', properties } }
    } as unknown as Properties); // an array has `items` instead of `properties`

  const rowFields = (store: Store) =>
    (
      stored(store).jsonSchema.properties.step.properties.list as unknown as {
        items: { properties: Properties };
      }
    ).items.properties; // the same difference as above

  const hiddenByRow = {
    home: address({ checkHidden: '(value, step, document, row) => !!row?.noAddress' })
  };

  it.each([
    ['one address', { home: address() }, [{}, {}]],
    ['the records tree', { home: address({ recordsTree: true }) }, [{}, {}]],
    ['two addresses', { home: address(), work: address() }, [{}, {}]],
    [
      'two addresses with the records tree',
      { home: address({ recordsTree: true }), work: address({ recordsTree: true }) },
      [{}, {}]
    ],
    [
      'one row hidden by an expression',
      { home: address({ hidden: '(document, value, row) => !!row?.noAddress' }) },
      [{ noAddress: true }, {}]
    ],
    ['one row hidden', hiddenByRow, [{ noAddress: true }, {}]],
    [
      'one row hidden, with the records tree',
      { home: address({ ...hiddenByRow.home, recordsTree: true }) },
      [{}, { noAddress: true }]
    ]
  ])('settles with two array rows: %s', async (_case, properties, list) => {
    const store = newStore(rows(properties));

    await open(store, { initialData: { step: { list } } });
    const listener = vi.fn();
    store.subscribe(listener);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'show' }));
    });

    expect(updates).toBeLessThan(MAX_UPDATES);
    expect(listener).not.toHaveBeenCalled();
    expect(Object.keys(rowFields(store))).toContain('home');
    const sources = (stored(store).jsonSchema.calcTriggers || []).map(({ source }) => source);
    expect(sources.some((source) => source.startsWith('step.list.0.'))).toBe(true);
    expect(sources.some((source) => source.startsWith('step.list.1.'))).toBe(true);
  });

  it('shows the fields only in the array row whose address is not hidden', async () => {
    const store = newStore(rows(hiddenByRow));

    await open(store, { initialData: { step: { list: [{ noAddress: true }, {}] } } });

    expect(shown('list.0.region')).not.toBeInTheDocument();
    expect(shown('list.1.region')).toBeInTheDocument();
  });

  it('hides the records tree of a hidden array row', async () => {
    const store = newStore(
      rows({ home: address({ ...hiddenByRow.home, recordsTree: true }) })
    );

    await open(store, { initialData: { step: { list: [{ noAddress: true }, {}] } } });

    expect(shown('list.0.ATU')).not.toBeInTheDocument();
    expect(shown('list.1.ATU')).toBeInTheDocument();
  });

  const atu = (id: string) => ({ atuId: id });

  // The row of the request, and what the register is searched for
  const requests = (keyId: number) =>
    requestRecords.mock.calls
      .filter(([key]) => key === keyId)
      .map(([, options]) => [options.control_index, options.search_equal ?? options.search_equal_2]);

  const expectRequests = async (keyId: number, expected: unknown[][]) => {
    await waitFor(
      () => expect(requests(keyId)).toEqual(expect.arrayContaining(expected)),
      { timeout: 3000 }
    );
    expected.forEach(([row, search]) => {
      const own = requests(keyId).filter(([index]) => index === row);
      expect(own.every(([, sent]) => sent === search)).toBe(true);
    });
  };

  it.each([
    ['one address', '', { home: address({ withNamedObjects: false }) }],
    [
      'two addresses',
      'home',
      {
        home: address({ withNamedObjects: false }),
        work: address({ withNamedObjects: false })
      }
    ]
  ])('searches the registers by the values of the own row with %s', async (_case, prefix, properties) => {
    register.real = true;
    const key = (field: string) => (prefix ? prefixed(prefix, [field])[0] : field);
    const row = (number: number) => ({
      [key('region')]: atu(`region${number}`),
      [key('district')]: atu(`district${number}`),
      [key('city')]: atu(`city${number}`)
    });
    const store = newStore(rows(properties));

    await open(store, {
      initialData: { step: { list: [row(1), row(2), { [key('region')]: {} }] } }
    });

    await expectRequests(410, [
      [0, 'region1'],
      [1, 'region2'],
      [2, 'unknown']
    ]);
    await expectRequests(411, [
      [0, 'district1'],
      [1, 'district2']
    ]);
    await expectRequests(412, [
      [0, 'region1||district1||city1'],
      [1, 'region2||district2||city2']
    ]);
  });

  it.each([
    ['one address', '', { home: address({ recordsTree: true, withNamedObjects: false }) }],
    [
      'two addresses',
      'home',
      {
        home: address({ recordsTree: true, withNamedObjects: false }),
        work: address({ recordsTree: true, withNamedObjects: false })
      }
    ]
  ])('shows and searches the street by the ATU of its row with %s', async (_case, prefix, properties) => {
    register.real = true;
    const key = prefix ? `${prefix}ATU` : 'ATU';
    const full = {
      region: atu('region1'),
      district: atu('district1'),
      city: atu('city1'),
      propertiesHasOptions: { city: true }
    };
    const store = newStore(rows(properties));

    await open(store, {
      initialData: { step: { list: [{ [key]: full }, { [key]: { region: atu('region2') } }] } }
    });

    await expectRequests(412, [[0, 'region1||district1||city1']]);
    expect(requests(412).filter(([row]) => row === 1)).toEqual([]);
  });

  it('searches by the values of the inner row of an array in an array', async () => {
    register.real = true;
    const inner = { type: 'array', items: { type: 'object', properties: { home: address() } } };
    const store = newStore(rows({ inner }));
    const row = (id: string) => ({ region: atu(id) });

    await open(store, {
      initialData: {
        step: { list: [{ inner: [row('a'), row('b')] }, { inner: [row('c')] }] }
      }
    });

    await waitFor(
      () =>
        expect(requests(410)).toEqual(
          expect.arrayContaining([
            [0, 'a'],
            [1, 'b'],
            [0, 'c']
          ])
        ),
      { timeout: 3000 }
    );
    expect(requests(410).map(([, search]) => search)).not.toContain('unknown');
  });

  const byRow = {
    hidden: '(document, value, row) => !!row?.noAddress',
    checkHidden: '(value, step, document, row) => !!row?.noAddress'
  };

  it.each([
    ['hidden', byRow.hidden, false],
    ['hidden', byRow.hidden, true],
    ['checkHidden', byRow.checkHidden, false],
    ['checkHidden', byRow.checkHidden, true]
  ])('hides all fields of one row with %s %s, records tree %s', async (name, expression, recordsTree) => {
    const home = address({ [name]: expression, recordsTree, withNamedObjects: false });
    const chosen = { region: atu('r'), district: atu('d'), city: atu('c') };
    const values = { ...chosen, ATU: { ...chosen, propertiesHasOptions: { city: true } } };
    const incomplete = recordsTree ? { ATU: { region: atu('r') } } : {};
    const store = newStore(rows({ home }));

    await open(store, {
      initialData: { step: { list: [{ ...values, noAddress: true }, values, incomplete] } }
    });

    const fields = recordsTree ? ['ATU', 'street'] : ['region', 'district', 'city', 'street'];
    [...fields, 'building.building', 'apt.apt'].forEach((field) => {
      expect(shown(`list.0.${field}`)).not.toBeInTheDocument();
      expect(shown(`list.1.${field}`)).toBeInTheDocument();
    });
    expect(shown(`list.2.${fields[0]}`)).toBeInTheDocument();
    fields.slice(1).forEach((field) => expect(shown(`list.2.${field}`)).not.toBeInTheDocument());
    expect(screen.getAllByRole('checkbox', { name: /private house/i })).toHaveLength(2);
  });

  it.each([
    ['hidden', byRow.hidden, false],
    ['hidden', byRow.hidden, true],
    ['checkHidden', byRow.checkHidden, false],
    ['checkHidden', byRow.checkHidden, true]
  ])('asks no register for unknown with %s %s, records tree %s', async (name, expression, recordsTree) => {
    register.real = true;
    const home = address({ [name]: expression, recordsTree, withNamedObjects: false });
    const chosen = { region: atu('r'), district: atu('d'), city: atu('c') };
    const values = recordsTree ? { ATU: { ...chosen, propertiesHasOptions: { city: true } } } : chosen;
    const incomplete = recordsTree ? { ATU: { region: atu('r') } } : {};
    const store = newStore(rows({ home }));

    await open(store, {
      initialData: { step: { list: [{ ...values, noAddress: true }, values, incomplete] } }
    });

    await waitFor(() => expect(requests(412).map(([row]) => row)).toContain(1), { timeout: 3000 });
    [410, 411, 412].forEach((keyId) => {
      expect(requests(keyId).filter(([row]) => row !== 1)).toEqual([]);
      expect(requests(keyId).map(([, search]) => search)).not.toContain('unknown');
    });
  });

  it('shows the fields of a row when a text `hidden` overrules `checkHidden`', async () => {
    const home = address({ hidden: '() => false', checkHidden: '() => true' });
    const store = newStore(rows({ home }));

    await open(store, { initialData: { step: { list: [{}] } } });

    ['region', 'building.building', 'apt.apt'].forEach((field) =>
      expect(shown(`list.0.${field}`)).toBeInTheDocument()
    );
    expect(shown('list.0.district')).not.toBeInTheDocument();
  });

  it('adds the conditions of the form to those of a hidden row', async () => {
    const home = address({
      checkHidden: byRow.checkHidden,
      properties: { region: { hidden: true }, district: { hidden: '() => false' } }
    });
    const store = newStore(rows({ home }));

    await open(store, { initialData: { step: { list: [{ noAddress: true }, {}] } } });

    expect(shown('list.0.region')).not.toBeInTheDocument();
    expect(shown('list.1.region')).not.toBeInTheDocument();
    expect(shown('list.0.district')).not.toBeInTheDocument();
    expect(shown('list.1.district')).toBeInTheDocument();
  });

  it.each(
    [{}, { hidden: false }].flatMap((own) =>
      [{ hidden: true }, { hidden: '() => true' }, { checkHidden: '() => true' }].flatMap((field) =>
        [
          { name: 'ATU', extra: { recordsTree: true }, input: 'ATU' },
          { name: 'street', extra: { withNamedObjects: null }, input: 'street.streetName' }
        ].map((target) => ({ ...target, own, field }))
      )
    )
  )(
    'hides $name of an array row as the form says: $field, address $own',
    async ({ name, extra, input, own, field }) => {
      const home = address({ ...extra, ...own, properties: { [name]: field } });
      const store = newStore(rows({ home }));

      await open(store, { initialData: { step: { list: [{}] } } });

      expect(shown(`list.0.${input}`)).not.toBeInTheDocument();
      expect(shown('list.0.building.building')).toBeInTheDocument();
    }
  );

  it('keeps the other conditions when one of the form does not parse', async () => {
    const home = address({ checkHidden: '(value) => {' });
    const store = newStore(rows({ home }));

    await open(store, { initialData: { step: { list: [{}] } } });

    expect(shown('list.0.region')).toBeInTheDocument();
    expect(shown('list.0.district')).not.toBeInTheDocument();
  });

  // The errors of the step, by row, with the schema as the store has it
  const rowErrors = async (properties: Properties) => {
    const store = newStore(rows(properties));
    const data = { step: { list: [{ noAddress: true }, {}] } };
    const view = await open(store, { initialData: structuredClone(data) });
    view.unmount();
    const schema = structuredClone(stored(store).jsonSchema.properties.step);
    const errors = validateData(structuredClone(data.step), schema as never, structuredClone(data));
    const paths = (errors as unknown as Array<Record<string, string>>).map(
      (error) => `${error.keyword} ${error.path ?? error.dataPath}`
    );
    return [0, 1].map((row) =>
      paths
        .filter((path) => new RegExp(`list\\W+${row}\\b`).test(path))
        .map((path) => path.replace(new RegExp(`list\\W+${row}\\b`), 'list'))
        .sort()
    );
  };

  const variants = ['hidden' as const, 'checkHidden' as const].flatMap((name) =>
    [false, true].flatMap((recordsTree) =>
      [1, 2].flatMap((count) =>
        [null, false].map((withNamedObjects) => ({ name, recordsTree, count, withNamedObjects }))
      )
    )
  );

  it.each([
    ...variants.map((variant) => ({ ...variant, extra: {} })),
    { ...variants[0], extra: { checkRequired: '() => true' } }
  ])(
    'requires nothing in a hidden row: $name, records tree $recordsTree, $count, names $withNamedObjects, $extra',
    async ({ name, recordsTree, count, withNamedObjects, extra }) => {
      const names = ['home', 'work'].slice(0, count);
      const addresses = (conditions: Record<string, unknown>) =>
        Object.fromEntries(
          names.map((key) => [
            key,
            address({ recordsTree, withNamedObjects, ...extra, ...conditions })
          ])
        );
      const [, today] = await rowErrors(addresses({}));

      const [hiddenRow, visibleRow] = await rowErrors(addresses({ [name]: byRow[name] }));

      expect(hiddenRow).toEqual([]);
      expect(visibleRow).toEqual(today);
      names.forEach((key) => {
        const field = (value: string) => (count > 1 ? prefixed(key, [value])[0] : value);
        expect(visibleRow.join()).toContain(`${field('building')}.building`);
        expect(visibleRow.join()).toContain(`${field('apt')}.apt`);
      });
    }
  );

  it.each([false, true])('hides the rows of an array in a pop-up, records tree %s', async (recordsTree) => {
    const home = address({ checkHidden: byRow.checkHidden, recordsTree });
    const store = newStore(rows({ home }));

    await open(store, {
      isPopup: true,
      initialData: { step: { list: [{ noAddress: true }, {}] } }
    });
    const listener = vi.fn();
    store.subscribe(listener);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'show' }));
    });

    expect(updates).toBeLessThan(MAX_UPDATES);
    expect(listener).not.toHaveBeenCalled();
    expect(rowFields(store).building).toBeDefined();
    expect(JSON.stringify(rowFields(store))).not.toContain('parentPath');
    const field = recordsTree ? 'ATU' : 'region';
    [field, 'building.building', 'apt.apt'].forEach((name) => {
      expect(shown(`list.0.${name}`)).not.toBeInTheDocument();
      expect(shown(`list.1.${name}`)).toBeInTheDocument();
    });
  });

  it('hides the flat number of a private house', async () => {
    const store = newStore(newTemplate({ home: address() }));
    await open(store);

    await act(async () => {
      fireEvent.click(screen.getByRole('checkbox', { name: /private house/i }));
    });

    expect(screen.getByRole('checkbox', { name: /private house/i })).toBeChecked();
    expect(shown('apt.apt')).not.toBeInTheDocument();
    expect(shown('apt.index')).not.toBeInTheDocument();
    expect(shown('building.index')).toBeInTheDocument();
  });
});
