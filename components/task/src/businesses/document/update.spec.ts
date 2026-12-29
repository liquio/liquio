import { Sandbox } from '@liquio/back-core';

import { DocumentBusiness } from './index';
import { DocumentValidatorService } from '../../services/document_validator';
import { getLog, getConfig, getModels, setAppContext, resetAppContext } from '../../lib/context';

// Wrap the real validator so constructor arguments can be asserted while its behaviour stays real.
jest.mock('../../services/document_validator', () => {
  const actual = jest.requireActual('../../services/document_validator');
  return {
    ...actual,
    DocumentValidatorService: jest.fn().mockImplementation((...args) => new actual.DocumentValidatorService(...args)),
  };
});

setAppContext({ log: { save: jest.fn() } as any });

describe('DocumentBusiness.update', () => {
  const jsonSchema = {
    properties: {
      step1: {
        properties: {
          fieldA: { type: 'string' },
          fieldB: { type: 'string', readOnly: true },
          initData: { type: 'string' },
        },
      },
    },
  };

  let documentBusiness: DocumentBusiness;
  let document: any;
  let updateData: jest.Mock;

  beforeEach(() => {
    setAppContext({ config: { register: { server: 'testserver', port: 'testport', token: 'testtoken', timeout: 1000 } } });
    new Sandbox(getConfig());

    // Bypass the singleton constructor: `update` only needs the sandbox and its own helper methods.
    documentBusiness = Object.create(DocumentBusiness.prototype);
    documentBusiness.sandbox = Sandbox.getInstance();

    document = {
      id: 'document-id',
      documentTemplateId: 1,
      isFinal: false,
      data: { step1: { fieldA: 'a', fieldB: 'b' } },
      task: { id: 'task-id', taskTemplate: { jsonSchema: {} } },
    };
    jest.spyOn(documentBusiness, 'findByIdAndCheckAccess').mockResolvedValue(document);

    updateData = jest.fn().mockImplementation(async (id, _userId, data) => ({ id, data }));
    setAppContext({
      models: {
        documentSignature: { getByDocumentId: jest.fn().mockResolvedValue([]) },
        documentTemplate: { findById: jest.fn().mockResolvedValue({ jsonSchema }) },
        document: { updateData },
      } as any,
    });
    setAppContext({
      businesses: {
        task: { calculateAndUpdateDraftExpiredAt: jest.fn().mockResolvedValue(undefined) },
      } as any,
    });

    (DocumentValidatorService as unknown as jest.Mock).mockClear();
  });

  afterEach(() => {
    setAppContext({ config: {} });
    jest.restoreAllMocks();
  });

  it('passes userInfo to the document validator', async () => {
    const userInfo = { userId: 'user-id', ipn: '1234567890' };
    await documentBusiness.update(
      'document-id',
      [{ path: 'step1.fieldA', value: 'A' }],
      'user-id',
      { all: [], head: [], member: [] } as any,
      userInfo,
    );
    expect(DocumentValidatorService).toHaveBeenCalledTimes(1);
    expect(DocumentValidatorService).toHaveBeenCalledWith(jsonSchema, undefined, userInfo);
  });

  it('passes undefined userInfo to the document validator when it is omitted', async () => {
    await documentBusiness.update('document-id', [{ path: 'step1.fieldA', value: 'A' }], 'user-id', { all: [], head: [], member: [] } as any);
    expect(DocumentValidatorService).toHaveBeenCalledWith(jsonSchema, undefined, undefined);
  });

  it('writes a deep copy of the document data and leaves the loaded document data untouched', async () => {
    const originalData = document.data;
    const originalStep = document.data.step1;

    await documentBusiness.update('document-id', [{ path: 'step1.fieldA', value: 'A' }], 'user-id', { all: [], head: [], member: [] } as any);

    const [, , writtenData] = updateData.mock.calls[0];
    expect(writtenData).toEqual({ step1: { fieldA: 'A', fieldB: 'b' } });
    expect(writtenData).not.toBe(originalData);
    expect(writtenData.step1).not.toBe(originalStep);
    expect(document.data).toBe(originalData);
    expect(document.data).toEqual({ step1: { fieldA: 'a', fieldB: 'b' } });
  });

  it('keeps a readOnly field out of the written data', async () => {
    await documentBusiness.update('document-id', [{ path: 'step1.fieldB', value: 'X' }], 'user-id', { all: [], head: [], member: [] } as any);
    const [, , writtenData] = updateData.mock.calls[0];
    expect(writtenData).toEqual({ step1: { fieldA: 'a', fieldB: 'b' } });
  });

  it('drops initData paths unless isFromSystemTask is set', async () => {
    await documentBusiness.update('document-id', [{ path: 'step1.initData', value: 'I' }], 'user-id', { all: [], head: [], member: [] } as any);
    const [, , writtenData] = updateData.mock.calls[0];
    expect(writtenData.step1.initData).toBeUndefined();
  });

  it('writes initData paths when isFromSystemTask is set in the options object', async () => {
    await documentBusiness.update(
      'document-id',
      [{ path: 'step1.initData', value: 'I' }],
      'user-id',
      { all: [], head: [], member: [] } as any,
      undefined,
      {
        isFromSystemTask: true,
      },
    );
    const [, , writtenData] = updateData.mock.calls[0];
    expect(writtenData.step1.initData).toBe('I');
  });

  it('forwards isKeepDocumentFile from the options object to updateData', async () => {
    await documentBusiness.update(
      'document-id',
      [{ path: 'step1.fieldA', value: 'A' }],
      'user-id',
      { all: [], head: [], member: [] } as any,
      undefined,
      {
        isKeepDocumentFile: true,
      },
    );
    expect(updateData).toHaveBeenCalledWith('document-id', 'user-id', expect.any(Object), true, true);
  });

  it('defaults isKeepDocumentFile to false', async () => {
    await documentBusiness.update('document-id', [{ path: 'step1.fieldA', value: 'A' }], 'user-id', { all: [], head: [], member: [] } as any);
    expect(updateData).toHaveBeenCalledWith('document-id', 'user-id', expect.any(Object), true, false);
  });

  it('ignores flags and triggerPath inherited by the options object', async () => {
    const options = Object.create({ isFromSystemTask: true, isKeepDocumentFile: true, triggerPath: 'not-an-array' });
    await documentBusiness.update(
      'document-id',
      [{ path: 'step1.initData', value: 'I' }],
      'user-id',
      { all: [], head: [], member: [] } as any,
      undefined,
      options,
    );
    expect(updateData).toHaveBeenCalledWith('document-id', 'user-id', expect.any(Object), true, false);
    const [, , writtenData] = updateData.mock.calls[0];
    expect(writtenData.step1.initData).toBeUndefined();
  });
});

describe('DocumentBusiness.update with calcTriggers and triggerPath', () => {
  const userUnitIds = { all: [], head: [], member: [] } as any;

  // Field `calc.result` / `calc.list` is readOnly; its trigger is recalculated on the front (trigger
  // `readOnly: true`) and checked on the server (`validate: true`).
  const makeJsonSchema = (resultSchema: Record<string, unknown>, calculate: string) => ({
    properties: {
      calc: {
        properties: {
          input: { type: 'string' },
          result: { readOnly: true, ...resultSchema },
          other: { type: 'string', readOnly: true },
        },
      },
      // A writable target, so a write to its parent object reaches it.
      s1: { properties: { t: { type: 'string' } } },
      // A writable object target, so a user can edit a field under it.
      s2: { properties: { obj: { type: 'object' } } },
    },
    calcTriggers: [
      { source: 'calc.input', target: 'calc.result', calculate, readOnly: true, validate: true },
      { source: 'calc.input', target: 's1.t', calculate: '(value) => value', validate: true },
      { source: 'calc.input', target: 's2.obj', calculate: '(value) => ({ v: value })', validate: true },
    ],
  });
  const scalarSchema = makeJsonSchema({ type: 'string' }, '(value) => value ? value.toUpperCase() : value');
  const objectSchema = makeJsonSchema(
    { type: 'object', properties: { name: { type: 'string' }, len: { type: 'number' } } },
    '(value) => ({ name: value, len: value.length })',
  );
  const arraySchema = makeJsonSchema({ type: 'array', items: { type: 'string' } }, '(value) => value.split("")');

  let documentBusiness: DocumentBusiness;
  let document: any;
  let updateData: jest.Mock;
  let findTemplateById: jest.Mock;

  const useSchema = (jsonSchema) => findTemplateById.mockResolvedValue({ jsonSchema });

  const update = (properties, triggerPath?: string[]) =>
    documentBusiness.update('document-id', properties, 'user-id', userUnitIds, undefined, triggerPath ? { triggerPath } : {});

  const writtenData = () => updateData.mock.calls[0][2];

  beforeEach(() => {
    setAppContext({ config: { register: { server: 'testserver', port: 'testport', token: 'testtoken', timeout: 1000 } } });
    new Sandbox(getConfig());

    documentBusiness = Object.create(DocumentBusiness.prototype);
    documentBusiness.sandbox = Sandbox.getInstance();

    document = {
      id: 'document-id',
      documentTemplateId: 1,
      isFinal: false,
      data: { calc: {} },
      task: { id: 'task-id', taskTemplate: { jsonSchema: {} } },
    };
    jest.spyOn(documentBusiness, 'findByIdAndCheckAccess').mockResolvedValue(document);

    updateData = jest.fn().mockImplementation(async (id, _userId, data) => ({ id, data }));
    findTemplateById = jest.fn();
    setAppContext({
      models: {
        documentSignature: { getByDocumentId: jest.fn().mockResolvedValue([]) },
        documentTemplate: { findById: findTemplateById },
        document: { updateData },
      } as any,
    });
    setAppContext({
      businesses: {
        task: { calculateAndUpdateDraftExpiredAt: jest.fn().mockResolvedValue(undefined) },
      } as any,
    });
    (getLog().save as jest.Mock).mockClear();
  });

  afterEach(() => {
    setAppContext({ config: {} });
    jest.restoreAllMocks();
  });

  describe('scalar target', () => {
    it('accepts an honestly recalculated target listed in triggerPath', async () => {
      useSchema(scalarSchema);
      await update(
        [
          { path: 'calc.input', value: 'abc' },
          { path: 'calc.result', value: 'ABC' },
        ],
        ['calc.result'],
      );
      expect(writtenData()).toEqual({ calc: { input: 'abc', result: 'ABC' } });
    });

    it('rejects a tampered target listed in triggerPath as a recalculation mismatch', async () => {
      useSchema(scalarSchema);
      const promise = update(
        [
          { path: 'calc.input', value: 'abc' },
          { path: 'calc.result', value: 'TAMPERED' },
        ],
        ['calc.result'],
      );
      await expect(promise).rejects.toMatchObject({ name: 'InvalidParamsError', message: 'CalcTrigger recalculation mismatch.' });
      expect(updateData).not.toHaveBeenCalled();
    });

    it('reports the mismatching target as the error cause', async () => {
      useSchema(scalarSchema);
      const error = await update(
        [
          { path: 'calc.input', value: 'abc' },
          { path: 'calc.result', value: 'TAMPERED' },
        ],
        ['calc.result'],
      ).catch((e) => e);
      expect(error.cause).toEqual([expect.objectContaining({ dataPath: 'calc.result' })]);
    });

    it('logs the mismatch with its target and source but not the value', async () => {
      useSchema(scalarSchema);
      await update(
        [
          { path: 'calc.input', value: 'abc' },
          { path: 'calc.result', value: 'TAMPERED' },
        ],
        ['calc.result'],
      ).catch(() => undefined);
      expect(getLog().save).toHaveBeenCalledWith('calc-triggers-validation-mismatch', { target: 'calc.result', source: 'calc.input' }, 'warn');
      expect(JSON.stringify((getLog().save as jest.Mock).mock.calls)).not.toContain('TAMPERED');
    });

    it('drops a readOnly target written without triggerPath and does not check it', async () => {
      useSchema(scalarSchema);
      await update([{ path: 'calc.result', value: 'TAMPERED' }]);
      expect(writtenData()).toEqual({ calc: {} });
    });
  });

  describe('object target', () => {
    it('accepts the first fill of the whole object listed in triggerPath and stores it as sent', async () => {
      useSchema(objectSchema);
      await update(
        [
          { path: 'calc.input', value: 'abc' },
          { path: 'calc.result', value: { name: 'abc', len: 3 } },
        ],
        ['calc.result'],
      );
      expect(writtenData()).toEqual({ calc: { input: 'abc', result: { name: 'abc', len: 3 } } });
    });

    it('accepts an honest recalculation sent as leaf sub-paths listed in triggerPath', async () => {
      useSchema(objectSchema);
      document.data = { calc: { input: 'abc', result: { name: 'abc', len: 3 } } };
      await update(
        [
          { path: 'calc.input', value: 'abcd' },
          { path: 'calc.result.name', value: 'abcd' },
          { path: 'calc.result.len', value: 4 },
        ],
        ['calc.result.name', 'calc.result.len'],
      );
      expect(writtenData()).toEqual({ calc: { input: 'abcd', result: { name: 'abcd', len: 4 } } });
    });

    it('rejects a tampered recalculation sent as leaf sub-paths as a recalculation mismatch', async () => {
      useSchema(objectSchema);
      document.data = { calc: { input: 'abc', result: { name: 'abc', len: 3 } } };
      const promise = update(
        [
          { path: 'calc.input', value: 'abcd' },
          { path: 'calc.result.name', value: 'abcd' },
          { path: 'calc.result.len', value: 99 },
        ],
        ['calc.result.name', 'calc.result.len'],
      );
      await expect(promise).rejects.toMatchObject({ message: 'CalcTrigger recalculation mismatch.' });
      expect(updateData).not.toHaveBeenCalled();
    });

    it('rejects a stale object when only one leaf sub-path is recalculated', async () => {
      useSchema(objectSchema);
      document.data = { calc: { input: 'abc', result: { name: 'abc', len: 3 } } };
      const promise = update(
        [
          { path: 'calc.input', value: 'abcd' },
          { path: 'calc.result.name', value: 'abcd' },
        ],
        ['calc.result.name'],
      );
      await expect(promise).rejects.toMatchObject({ message: 'CalcTrigger recalculation mismatch.' });
    });
  });

  describe('array target', () => {
    it('accepts the first fill of the whole array listed in triggerPath', async () => {
      useSchema(arraySchema);
      await update(
        [
          { path: 'calc.input', value: 'ab' },
          { path: 'calc.result', value: ['a', 'b'] },
        ],
        ['calc.result'],
      );
      expect(writtenData()).toEqual({ calc: { input: 'ab', result: ['a', 'b'] } });
    });

    it('accepts an honest recalculation sent as an item path listed in triggerPath', async () => {
      useSchema(arraySchema);
      document.data = { calc: { input: 'ab', result: ['a', 'b'] } };
      await update(
        [
          { path: 'calc.input', value: 'abc' },
          { path: 'calc.result.2', value: 'c' },
        ],
        ['calc.result.2'],
      );
      expect(writtenData()).toEqual({ calc: { input: 'abc', result: ['a', 'b', 'c'] } });
    });

    it('rejects a tampered item path listed in triggerPath as a recalculation mismatch', async () => {
      useSchema(arraySchema);
      document.data = { calc: { input: 'ab', result: ['a', 'b'] } };
      const promise = update(
        [
          { path: 'calc.input', value: 'abc' },
          { path: 'calc.result.2', value: 'TAMPERED' },
        ],
        ['calc.result.2'],
      );
      await expect(promise).rejects.toMatchObject({ message: 'CalcTrigger recalculation mismatch.' });
    });
  });

  describe('invalid triggerPath', () => {
    it('rejects a triggerPath naming a readOnly field that is not a calcTrigger target', async () => {
      useSchema(scalarSchema);
      const promise = update([{ path: 'calc.other', value: 'X' }], ['calc.other']);
      await expect(promise).rejects.toMatchObject({ name: 'InvalidParamsError', message: 'Invalid trigger path.', cause: ['calc.other'] });
      expect(updateData).not.toHaveBeenCalled();
    });

    it('rejects a triggerPath naming a sibling that shares the target name as a prefix', async () => {
      useSchema(scalarSchema);
      await expect(update([{ path: 'calc.resultX', value: 'X' }], ['calc.resultX'])).rejects.toMatchObject({ message: 'Invalid trigger path.' });
    });

    it('rejects a triggerPath naming a parent of a target', async () => {
      useSchema(scalarSchema);
      await expect(update([{ path: 'calc', value: { result: 'X' } }], ['calc'])).rejects.toMatchObject({ message: 'Invalid trigger path.' });
    });
  });

  describe('written paths scope', () => {
    it('does not check a target inside a written parent object on PUT', async () => {
      useSchema(scalarSchema);
      document.data = { calc: {}, s1: {} };
      await update([
        { path: 'calc.input', value: 'abc' },
        { path: 's1', value: { t: 'TAMPERED' } },
      ]);
      expect(writtenData().s1).toEqual({ t: 'TAMPERED' });
    });

    it('checks a writable target written directly without triggerPath', async () => {
      useSchema(scalarSchema);
      document.data = { calc: { input: 'abc' }, s1: {} };
      await expect(update([{ path: 's1.t', value: 'TAMPERED' }])).rejects.toMatchObject({ message: 'CalcTrigger recalculation mismatch.' });
    });

    it('does not check a writable object target when only a field under it is written', async () => {
      useSchema(scalarSchema);
      document.data = { calc: { input: 'abc' }, s2: { obj: { v: 'abc' } } };
      await update([{ path: 's2.obj.note', value: 'edited by the user' }]);
      expect(writtenData().s2).toEqual({ obj: { v: 'abc', note: 'edited by the user' } });
    });

    it('checks a writable object target when a field under it is listed in triggerPath', async () => {
      useSchema(scalarSchema);
      document.data = { calc: { input: 'abc' }, s2: { obj: { v: 'abc' } } };
      await expect(update([{ path: 's2.obj.note', value: 'edited by the user' }], ['s2.obj.note'])).rejects.toMatchObject({
        message: 'CalcTrigger recalculation mismatch.',
      });
    });

    it('does not check targets when only their source is written', async () => {
      useSchema(scalarSchema);
      document.data = { calc: { input: 'abc', result: 'ABC' }, s1: { t: 'abc' } };
      await update([{ path: 'calc.input', value: 'xyz' }]);
      expect(writtenData()).toEqual({ calc: { input: 'xyz', result: 'ABC' }, s1: { t: 'abc' } });
    });
  });
});

describe('DocumentBusiness.update with checkSchemaAllowList', () => {
  const jsonSchema = { properties: { step1: { properties: { fieldA: { type: 'string' } } } } };
  const userUnitIds = { all: [], head: [], member: [] } as any;
  const unknownPath = [{ path: 'unknownStep', value: { a: 1 } }];

  let documentBusiness: DocumentBusiness;
  let updateData: jest.Mock;

  const update = (properties, options: any = { checkSchemaAllowList: true }) =>
    documentBusiness.update('document-id', properties, 'user-id', userUnitIds, undefined, options);

  beforeEach(() => {
    setAppContext({ config: { register: { server: 'testserver', port: 'testport', token: 'testtoken', timeout: 1000 } } });
    new Sandbox(getConfig());

    documentBusiness = Object.create(DocumentBusiness.prototype);
    documentBusiness.sandbox = Sandbox.getInstance();
    jest.spyOn(documentBusiness, 'findByIdAndCheckAccess').mockResolvedValue({
      id: 'document-id',
      documentTemplateId: 1,
      isFinal: false,
      data: { step1: { fieldA: 'a' } },
      task: { id: 'task-id', taskTemplate: { jsonSchema: {} } },
    } as any);

    updateData = jest.fn().mockImplementation(async (id, _userId, data) => ({ id, data }));
    setAppContext({
      models: {
        documentSignature: { getByDocumentId: jest.fn().mockResolvedValue([]) },
        documentTemplate: { findById: jest.fn().mockResolvedValue({ jsonSchema }) },
        document: { updateData },
      } as any,
    });
    setAppContext({
      businesses: {
        task: { calculateAndUpdateDraftExpiredAt: jest.fn().mockResolvedValue(undefined) },
      } as any,
    });
    (getLog().save as jest.Mock).mockClear();
  });

  afterEach(() => {
    setAppContext({ config: {} });
    jest.restoreAllMocks();
  });

  it('rejects an unknown path in enforce mode and writes nothing', async () => {
    await expect(update(unknownPath)).rejects.toMatchObject({ message: 'Property is not defined in the document schema.' });
    expect(updateData).not.toHaveBeenCalled();
    expect(getLog().save).toHaveBeenCalledWith(
      'document-update-path-not-in-schema',
      expect.objectContaining({ paths: ['unknownStep'], mode: 'enforce' }),
      'warn',
    );
  });

  it('logs and writes in log mode', async () => {
    getConfig().documents = { schemaAllowList: 'log' };
    await update(unknownPath);
    expect(getLog().save).toHaveBeenCalledWith('document-update-path-not-in-schema', expect.objectContaining({ mode: 'log' }), 'info');
    expect(updateData).toHaveBeenCalled();
  });

  it('does not check in off mode', async () => {
    getConfig().documents = { schemaAllowList: 'off' };
    await update(unknownPath);
    expect(getLog().save).not.toHaveBeenCalledWith('document-update-path-not-in-schema', expect.anything(), expect.anything());
    expect(updateData).toHaveBeenCalled();
  });

  it('does not check without the flag', async () => {
    await update(unknownPath, {});
    expect(getLog().save).not.toHaveBeenCalledWith('document-update-path-not-in-schema', expect.anything(), expect.anything());
    expect(updateData).toHaveBeenCalled();
  });

  it('accepts a declared path', async () => {
    await update([{ path: 'step1.fieldA', value: 'b' }]);
    expect(updateData).toHaveBeenCalled();
  });

  describe('fields written by the cabinet itself', () => {
    const useSchema = (schema) =>
      setAppContext({ models: { ...getModels(), documentTemplate: { findById: async () => ({ jsonSchema: schema }) } } as any });

    it.each([
      [
        'a multilingual form',
        { multiLanguage: true, ...jsonSchema },
        [
          { path: 'lang', value: 'EN' },
          { path: 'languageCode', value: 'en' },
        ],
        { lang: 'EN', languageCode: 'en', step1: { fieldA: 'b' } },
      ],
      [
        'an address with separate registers',
        { properties: { step1: { properties: { fieldA: { type: 'string' }, address: { control: 'address', recordsTree: false } } } } },
        [
          { path: 'step1.region', value: { id: 1 } },
          { path: 'step1.building.index', value: '01001' },
        ],
        { step1: { fieldA: 'b', region: { id: 1 }, building: { index: '01001' } } },
      ],
    ])('saves %s together with a normal field', async (_name, schema, fields, expected) => {
      useSchema(schema);
      await update([...fields, { path: 'step1.fieldA', value: 'b' }]);
      expect(updateData.mock.calls[0][2]).toEqual(expected);
    });

    it.each([
      ['a multilingual form', { multiLanguage: true, ...jsonSchema }, { path: 'lang', value: 'EN' }],
      [
        'an address with separate registers',
        { properties: { step1: { properties: { fieldA: { type: 'string' }, address: { control: 'address', recordsTree: false } } } } },
        { path: 'step1.region', value: { id: 1 } },
      ],
    ])('saves nothing of %s when the same call writes an unknown field', async (_name, schema, field) => {
      useSchema(schema);
      await expect(update([field, { path: 'step1.fieldA', value: 'b' }, { path: 'step1.unknown', value: 1 }])).rejects.toMatchObject({
        name: 'InvalidParamsError',
        cause: ['step1.unknown'],
      });
      expect(updateData).not.toHaveBeenCalled();
    });

    const inStep = (properties: object) => ({ properties: { step1: { properties: { fieldA: { type: 'string' }, ...properties } } } });
    const address = (extra: object = {}) => ({ control: 'address', recordsTree: false, ...extra });
    const write = (name: string, value: unknown = 'x') => ({ path: `step1.${name}`, value });
    const writtenStep = () => updateData.mock.calls[0][2].step1;
    const useData = (step1: object) =>
      jest.spyOn(documentBusiness, 'findByIdAndCheckAccess').mockResolvedValue({
        id: 'document-id',
        documentTemplateId: 1,
        isFinal: false,
        data: { step1 },
        task: { id: 'task-id', taskTemplate: { jsonSchema: {} } },
      } as any);

    const protectedDefinitions = { note: { readOnly: true }, paid: { control: 'payment' } };

    it.each([
      ['properties', { properties: protectedDefinitions }],
      ['inject', { inject: [{ position: 'region', control: protectedDefinitions }] }],
    ])('drops writes to the readOnly and payment fields added by %s', async (_name, extra) => {
      useSchema(inStep({ address: address(extra) }));
      await update([write('note'), write('paid'), write('fieldA', 'b')]);
      expect(writtenStep()).toEqual({ fieldA: 'b' });
    });

    it.each([
      ['checkReadonly that returns true', { checkReadonly: '() => true' }],
      ['checkReadOnly that returns true', { checkReadOnly: '() => true' }],
      ['verifiedUserInfo', { control: 'verifiedUserInfo' }],
      ['externalReaderCheck', { control: 'externalReaderCheck' }],
      ['payment.*', { control: 'payment.widget' }],
      ['an external-reader value', { value: 'external-reader.users.name' }],
    ])('drops a write to an added field with %s', async (_name, definition) => {
      useSchema(inStep({ address: address({ properties: { note: definition } }) }));
      await update([write('note'), write('fieldA', 'b')]);
      expect(writtenStep()).toEqual({ fieldA: 'b' });
    });

    it('saves an added field whose checkReadonly returns false', async () => {
      useSchema(inStep({ address: address({ properties: { note: { checkReadonly: '() => false' } } }) }));
      await update([write('note')]);
      expect(writtenStep()).toEqual({ fieldA: 'a', note: 'x' });
    });

    it.each([
      ['is readOnly', { readOnly: true }],
      ['has a checkReadonly that returns true', { checkReadonly: '() => true' }],
    ])('drops all fields of an address that %s, also as a delete', async (_name, rule) => {
      useSchema(inStep({ address: address({ ...rule, properties: { note: { type: 'string' } } }) }));
      useData({ fieldA: 'a', city: 'old' });
      await update([write('region'), write('building.index'), write('note'), write('city', undefined), write('fieldA', 'b')]);
      expect(writtenStep()).toEqual({ fieldA: 'b', city: 'old' });
    });

    it.each([{ readOnly: true }, { checkReadonly: '() => true' }])(
      'drops only the fields of the protected one of two addresses, %j',
      async (rule) => {
        useSchema(inStep({ home: address(rule), work: address() }));
        await update([write('homeRegion'), write('workRegion')]);
        expect(writtenStep()).toEqual({ fieldA: 'a', workRegion: 'x' });
      },
    );

    it.each([
      ['region redefined by properties', { properties: { region: { readOnly: true } } }, 'region'],
      ['building.index redefined by properties', { properties: { building: { properties: { index: { readOnly: true } } } } }, 'building.index'],
      [
        'a field injected at building.korpus',
        { inject: [{ position: 'building.korpus', control: { entrance: { readOnly: true } } }] },
        'building.entrance',
      ],
    ])('drops %s', async (_name, extra, path) => {
      useSchema(inStep({ address: address(extra) }));
      await update([write(path), write('city')]);
      expect(writtenStep()).toEqual({ fieldA: 'a', city: 'x' });
    });

    it.each([
      ['a readOnly added field', { properties: { note: { readOnly: true } } }, { note: 'old', region: 'x', city: 'x' }],
      ['the fields of a readOnly address', { readOnly: true }, { note: 'old', region: 'old', city: 'old' }],
      ['the fields of an address with checkReadonly', { checkReadonly: '() => true' }, { note: 'old', region: 'old', city: 'old' }],
    ])('keeps the stored values of %s in a whole step object', async (_name, extra, expected) => {
      const definitions = { note: { type: 'string' }, ...(extra as { properties?: object }).properties };
      useSchema(inStep({ address: address({ ...extra, properties: definitions }) }));
      useData({ fieldA: 'a', note: 'old', region: 'old', city: 'old' });
      await update([{ path: 'step1', value: { fieldA: 'b', note: 'x', region: 'x', city: 'x' } }]);
      expect(writtenStep()).toEqual({ fieldA: 'b', ...expected });
    });

    it.each(['constructor', '__proto__'])('refuses the path of a control named %s and saves nothing', async (name) => {
      useSchema({ properties: { step1: { properties: JSON.parse(`{"${name}":{"control":"address","recordsTree":false}}`) } } });
      await expect(update([write(name)])).rejects.toMatchObject({ name: 'InvalidParamsError' });
      expect(updateData).not.toHaveBeenCalled();
    });
  });
});

afterAll(() => {
  resetAppContext();
});
