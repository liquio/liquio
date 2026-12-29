import { RECORD_SEPARATOR, REGISTER_SEPARATOR, formatEndMark } from '../lib/register_stream_format';
import { RegisterStreamImportBusiness } from './register_stream_import';

interface KeyValues {
  id?: number;
  isEncrypted?: boolean;
  toSearchString?: string;
}

interface RecordValues {
  id?: string;
  data?: object;
}

const key = (id: number, extra: object = {}) => ({ id, registerId: 1, name: `key ${id}`, toSearchString: 'fn', ...extra });
const record = (id: string, keyId = 10, extra: object = {}) => ({ id, registerId: 1, keyId, data: { secret: `value-${id}` }, ...extra });

const fileOf = (keys: object[], records: object[] = []) =>
  JSON.stringify({ id: 1, name: 'reg', keys: { data: keys } }) +
  REGISTER_SEPARATOR +
  records.map((item) => RECORD_SEPARATOR + JSON.stringify(item)).join('') +
  formatEndMark(records.length);

const uploadOf = (text: string) => ({
  read: async function* () {
    yield Buffer.from(text);
  },
  close: jest.fn(),
});

const setup = () => {
  const log = { save: jest.fn() };
  const registerModel = {
    findByIdFresh: jest.fn(),
    create: jest.fn(async ({ id }: { id?: number }) => ({ data: { id: id ?? 99 } })),
    update: jest.fn(),
  };
  const keyModel = {
    model: { findByPk: jest.fn() },
    create: jest.fn(async ({ id, isEncrypted, toSearchString }: KeyValues) => ({ data: { id, isEncrypted, toSearchString } })),
    update: jest.fn(async (id: number, { isEncrypted, toSearchString }: KeyValues) => ({ data: { id, isEncrypted, toSearchString } })),
  };
  const recordModel = {
    model: { findByPk: jest.fn() },
    create: jest.fn(async ({ id }: RecordValues) => ({ data: { id } })),
    update: jest.fn(async (id: string) => ({ data: { id } })),
    countAll: jest.fn().mockResolvedValue(0),
    getByKeyId: jest.fn().mockResolvedValue({ data: [] }),
    delete: jest.fn(),
  };
  const sandbox = { evalWithArgs: jest.fn().mockReturnValue(['a', 'b']) };
  const business: RegisterStreamImportBusiness = Object.create(RegisterStreamImportBusiness.prototype);
  Object.assign(business, { log, registerModel, keyModel, recordModel, sandbox });

  const run = (text: string, clearRecords = false, accessInfo?: { userId: string; userName: string; assertedBy: string }) =>
    business.import(uploadOf(text), { clearRecords, user: 'tester', accessInfo });
  const writes = [
    registerModel.create,
    registerModel.update,
    keyModel.create,
    keyModel.update,
    recordModel.create,
    recordModel.update,
    recordModel.delete,
  ];
  return { run, writes, log, registerModel, keyModel, recordModel, sandbox };
};

describe('RegisterStreamImportBusiness', () => {
  it('saves the records after a failed one and skips the deletion', async () => {
    const { run, recordModel } = setup();
    recordModel.create.mockRejectedValueOnce(new Error('boom'));

    const result = await run(fileOf([key(10)], [record('r1'), record('r2')]), true);

    expect(result.created.records).toEqual(['r2']);
    expect(result.failed.records).toEqual([{ id: 'r1', keyId: 10, operation: 'save', message: 'Can not create or update record.' }]);
    expect(result.clearRecordsSkipped).toBe(true);
    expect(recordModel.getByKeyId).not.toHaveBeenCalled();
    expect(recordModel.delete).not.toHaveBeenCalled();
  });

  it('does not save the records of a key that failed, and imports the other keys', async () => {
    const { run, keyModel, recordModel } = setup();
    keyModel.create.mockRejectedValueOnce(new Error('boom'));

    const result = await run(fileOf([key(10), key(20)], [record('r1', 10), record('r2', 20)]));

    expect(result.failed.keys).toEqual([{ id: 10, message: 'Can not create or update key.' }]);
    expect(result.failed.records).toEqual([{ id: 'r1', keyId: 10, operation: 'save', message: 'Key was not imported.' }]);
    expect(result.created.keys).toEqual([20]);
    expect(result.created.records).toEqual(['r2']);
    expect(recordModel.create).toHaveBeenCalledTimes(1);
  });

  it('does not change a key of another register', async () => {
    const { run, keyModel } = setup();
    keyModel.model.findByPk.mockResolvedValue({ register_id: 2, is_encrypted: false });

    const result = await run(fileOf([key(10)]));

    expect(result.failed.keys).toEqual([{ id: 10, message: 'Key belongs to another register.' }]);
    expect(keyModel.update).not.toHaveBeenCalled();
    expect(keyModel.create).not.toHaveBeenCalled();
  });

  it('does not change the encryption of a key with records, nor its records', async () => {
    const { run, keyModel, recordModel } = setup();
    keyModel.model.findByPk.mockResolvedValue({ register_id: 1, is_encrypted: false });
    recordModel.countAll.mockResolvedValue(3);

    const result = await run(fileOf([key(10, { isEncrypted: true })], [record('r1')]));

    expect(result.failed.keys).toEqual([{ id: 10, message: 'Can not change encryption status for a key with existing records.' }]);
    expect(result.failed.records).toEqual([{ id: 'r1', keyId: 10, operation: 'save', message: 'Key was not imported.' }]);
    expect(keyModel.update).not.toHaveBeenCalled();
  });

  it('changes the encryption of a key without records', async () => {
    const { run, keyModel, recordModel } = setup();
    keyModel.model.findByPk.mockResolvedValue({ register_id: 1, is_encrypted: false });

    const result = await run(fileOf([key(10, { isEncrypted: true })], [record('r1')]));

    expect(result.updated.keys).toEqual([10]);
    expect(recordModel.create).toHaveBeenCalledWith(expect.objectContaining({ isEncrypted: true }), true, { accessInfo: {} });
  });

  it('keeps the encryption state when the file does not have it', async () => {
    const { run, keyModel, recordModel } = setup();
    keyModel.model.findByPk.mockResolvedValue({ register_id: 1, is_encrypted: true });
    recordModel.countAll.mockResolvedValue(3);

    const result = await run(fileOf([key(10)]));

    expect(result.updated.keys).toEqual([10]);
    expect(keyModel.update).toHaveBeenCalledWith(10, expect.objectContaining({ isEncrypted: undefined }));
  });

  it.each([
    ['key', { register_id: 1, key_id: 20 }],
    ['register', { register_id: 2, key_id: 10 }],
  ])('does not move a record of another %s', async (_owner, existing) => {
    const { run, recordModel } = setup();
    recordModel.model.findByPk.mockResolvedValue(existing);

    const result = await run(fileOf([key(10)], [record('r1')]));

    expect(result.failed.records).toEqual([{ id: 'r1', keyId: 10, operation: 'save', message: 'Record belongs to another key or register.' }]);
    expect(recordModel.update).not.toHaveBeenCalled();
    expect(recordModel.create).not.toHaveBeenCalled();
  });

  it('does not create a record whose lookup failed', async () => {
    const { run, recordModel } = setup();
    recordModel.model.findByPk.mockRejectedValue(new Error('db is down'));

    const result = await run(fileOf([key(10)], [record('r1')]));

    expect(result.failed.records).toEqual([{ id: 'r1', keyId: 10, operation: 'save', message: 'Can not create or update record.' }]);
    expect(recordModel.create).not.toHaveBeenCalled();
  });

  it('saves a parent key before its child and accepts a parent that is only in the database', async () => {
    const { run, keyModel } = setup();

    const result = await run(fileOf([key(11, { parentId: 10 }), key(10, { parentId: 5 })]));

    expect(result.created.keys).toEqual([10, 11]);
    expect(keyModel.create.mock.calls.map(([values]) => values.id)).toEqual([10, 11]);
    expect(result.failed.keys).toEqual([]);
  });

  it('saves a record without search strings when the function throws', async () => {
    const { run, recordModel, sandbox, log } = setup();
    sandbox.evalWithArgs.mockImplementation(() => {
      throw new Error('bad function');
    });

    const result = await run(fileOf([key(10)], [record('r1')]));

    expect(recordModel.create).toHaveBeenCalledWith(expect.objectContaining({ searchString: null, searchString2: null, searchString3: null }), true, {
      accessInfo: {},
    });
    expect(result.created.records).toEqual(['r1']);
    expect(result.failed.records).toEqual([]);
    expect(log.save.mock.calls).toEqual([['stream-import-search-string-error', { recordId: 'r1', keyId: 10, error: 'Error' }]]);
  });

  it('lists a record that could not be deleted and deletes the others', async () => {
    const { run, recordModel } = setup();
    recordModel.getByKeyId.mockResolvedValue({ data: [{ id: 'r1' }, { id: 'old1' }, { id: 'old2' }] });
    recordModel.delete.mockRejectedValueOnce(new Error('locked'));

    const result = await run(fileOf([key(10)], [record('r1')]), true);

    expect(recordModel.getByKeyId).toHaveBeenCalledWith(10, false, { attributes: ['id'] });
    expect(result.failed.records).toEqual([{ id: 'old1', keyId: 10, operation: 'delete', message: 'Can not delete record.' }]);
    expect(result.deleted.records).toEqual(['old2']);
    expect(result.clearRecordsSkipped).toBe(false);
  });

  it.each([
    [true, true],
    [false, false],
  ])('saves a reduced file and deletes nothing (clear_records=%s)', async (clearRecords, isSkipped) => {
    const { run, recordModel } = setup();
    recordModel.getByKeyId.mockResolvedValue({ data: [{ id: 'r1' }, { id: 'hidden' }] });
    const file = fileOf([key(10)], [record('r1')]).replace(formatEndMark(1), () => formatEndMark(1, true));

    const result = await run(file, clearRecords);

    expect(result.created.records).toEqual(['r1']);
    expect(result.failed).toEqual({ keys: [], records: [] });
    expect(recordModel.delete).not.toHaveBeenCalled();
    expect(result.clearRecordsSkipped).toBe(isSkipped);
  });

  it('writes nothing when the file is damaged at its last record', async () => {
    const { run, writes } = setup();
    const file = fileOf([key(10)], [record('r1'), record('r2')]);

    await expect(run(file.slice(0, file.lastIndexOf('value-r2')))).rejects.toMatchObject({ httpStatusCode: 400 });

    for (const write of writes) expect(write).not.toHaveBeenCalled();
  });

  it.each([
    ['a key of another register', fileOf([key(10, { registerId: 2 })])],
    ['a record of another register', fileOf([key(10)], [record('r1', 10, { registerId: 2 })])],
    ['a record of an unknown key', fileOf([key(10)], [record('r1', 30)])],
    ['cyclic key parents', fileOf([key(10, { parentId: 11 }), key(11, { parentId: 10 })])],
    ['two keys with one ID', fileOf([key(10), key(10)])],
    ['a bad ID', fileOf([key(10, { parentId: 'x' })])],
    ['a key that is not an object', fileOf([[]])],
    ['no keys', JSON.stringify({ id: 1 })],
  ])('refuses a file with %s', async (_name, file) => {
    const { run, writes } = setup();

    await expect(run(file)).rejects.toMatchObject({ httpStatusCode: 400, name: 'RegisterStreamFormatError' });

    for (const write of writes) expect(write).not.toHaveBeenCalled();
  });

  it('gives a register without an ID a new one, and its keys belong to it', async () => {
    const { run, keyModel } = setup();

    const result = await run(JSON.stringify({ name: 'reg', keys: { data: [key(10)] } }));

    expect(result.created.registers).toEqual([99]);
    expect(keyModel.create).toHaveBeenCalledWith(expect.objectContaining({ registerId: 99 }));
  });

  it('refuses the file when the register can not be saved', async () => {
    const { run, registerModel, keyModel } = setup();
    registerModel.create.mockRejectedValue(new Error('no parent'));

    await expect(run(fileOf([key(10)]))).rejects.toMatchObject({ httpStatusCode: 400, message: 'Can not create or update register.' });

    expect(keyModel.create).not.toHaveBeenCalled();
  });

  it('passes the person and access info of the request to create, update and delete, not those of the file', async () => {
    const { run, recordModel } = setup();
    recordModel.model.findByPk.mockImplementation(async (id: string) => (id === 'r2' ? { register_id: 1, key_id: 10 } : null));
    recordModel.getByKeyId.mockResolvedValue({ data: [{ id: 'old' }] });
    const forged = { person: { id: 'forged' }, historyMeta: { accessInfo: { userId: 'forged' } } };
    const accessInfo = { userId: 'u1', userName: 'User One', assertedBy: 'tester' };
    const person = { id: 'u1', name: 'User One' };

    await run(fileOf([key(10)], [record('r1', 10, { meta: forged, ...forged }), record('r2', 10, { meta: forged })]), true, accessInfo);

    expect(recordModel.create).toHaveBeenCalledWith(expect.objectContaining({ person }), true, { accessInfo });
    expect(recordModel.update).toHaveBeenCalledWith('r2', expect.objectContaining({ person }), true, { accessInfo });
    expect(recordModel.delete).toHaveBeenCalledWith('old', 'tester', person, { accessInfo });
  });

  const accessInfo = { userId: 'u1', userName: 'User One', assertedBy: 'tester' };
  const caller = { userId: 'u1', name: 'User One' };
  const stored = { userId: 's1', name: 'Stored' };
  const forged = { createdByPerson: { userId: 'forged' }, updatedByPerson: { userId: 'forged' } };
  const authoredFile = (registerExtra: object, keys: object[]) =>
    JSON.stringify({ id: 1, name: 'reg', ...registerExtra, keys: { data: keys } }) + REGISTER_SEPARATOR + formatEndMark(0);

  it('takes the authors of an existing key from the database and of a new key from the request', async () => {
    const { run, keyModel } = setup();
    keyModel.model.findByPk.mockImplementation(async (id: number) => (id === 10 ? { register_id: 1, meta: { createdByPerson: stored } } : null));

    await run(authoredFile({}, [key(10, { meta: forged }), key(20, { meta: forged })]), false, accessInfo);

    expect(keyModel.update.mock.calls[0][1]).toHaveProperty('meta', { createdByPerson: stored, updatedByPerson: caller });
    expect(keyModel.create.mock.calls[0][0]).toHaveProperty('meta', { createdByPerson: caller });
  });

  it('does not take a creator from the file when the database has none', async () => {
    const { run, registerModel, keyModel } = setup();
    registerModel.findByIdFresh.mockResolvedValue({ data: { meta: {} } });
    keyModel.model.findByPk.mockResolvedValue({ register_id: 1, meta: null });

    await run(authoredFile({ meta: forged }, [key(10, { meta: forged })]), false, accessInfo);

    expect(registerModel.update).toHaveBeenCalledWith(1, expect.objectContaining({ meta: { updatedByPerson: caller } }));
    expect(keyModel.update.mock.calls[0][1]).toHaveProperty('meta', { updatedByPerson: caller });
  });

  it('keeps the other stored meta fields when the file has no meta', async () => {
    const { run, registerModel, keyModel } = setup();
    const meta = { group: 'a', createdByPerson: stored, updatedByPerson: stored };
    registerModel.findByIdFresh.mockResolvedValue({ data: { meta } });
    keyModel.model.findByPk.mockResolvedValue({ register_id: 1, meta });
    const expected = { group: 'a', createdByPerson: stored, updatedByPerson: caller };

    await run(authoredFile({}, [key(10)]), false, accessInfo);

    expect(registerModel.update).toHaveBeenCalledWith(1, expect.objectContaining({ meta: expected }));
    expect(keyModel.update.mock.calls[0][1]).toHaveProperty('meta', expected);
  });

  type Mocks = ReturnType<typeof setup>;

  const secret = 'value-r1';
  const databaseError = () =>
    Object.assign(new Error(`invalid input ${secret}`), {
      name: 'SequelizeDatabaseError',
      errors: [{ value: secret }],
      sql: `INSERT ${secret}`,
      parameters: [secret],
      original: Object.assign(new Error(secret), { code: '22P02', detail: secret }),
    });

  const logCases: [string, (mocks: Mocks, error: unknown) => void, object][] = [
    ['register', ({ registerModel }, error) => registerModel.create.mockRejectedValue(error), { registerId: 1 }],
    ['key', ({ keyModel }, error) => keyModel.create.mockRejectedValue(error), { keyId: 10 }],
    ['record', ({ recordModel }, error) => recordModel.create.mockRejectedValue(error), { recordId: 'r1', keyId: 10 }],
    [
      'search-string',
      ({ sandbox }, error) =>
        sandbox.evalWithArgs.mockImplementation(() => {
          throw error;
        }),
      { recordId: 'r1', keyId: 10 },
    ],
    [
      'delete',
      ({ recordModel }, error) => {
        recordModel.getByKeyId.mockResolvedValue({ data: [{ id: 'old' }] });
        recordModel.delete.mockRejectedValue(error);
      },
      { recordId: 'old', keyId: 10 },
    ],
  ];

  const logOf = async (arrange: (mocks: Mocks, error: unknown) => void, error: unknown) => {
    const mocks = setup();
    arrange(mocks, error);
    // A refused register rejects the import; the log is what is checked here.
    await mocks.run(fileOf([key(10)], [record('r1')]), true).catch(() => undefined);
    return mocks.log.save.mock.calls;
  };

  it.each(logCases)('logs the IDs, name and code of a %s error, no texts', async (entry, arrange, ids) => {
    const calls = await logOf(arrange, databaseError());

    expect(calls).toContainEqual([`stream-import-${entry}-error`, { ...ids, error: 'SequelizeDatabaseError', code: '22P02' }]);
    expect(JSON.stringify(calls)).not.toContain(secret);
  });

  it.each(logCases)('does not log a thrown %s value that is not an Error', async (entry, arrange, ids) => {
    const calls = await logOf(arrange, `failed on ${secret}`);

    expect(calls).toContainEqual([`stream-import-${entry}-error`, ids]);
    expect(JSON.stringify(calls)).not.toContain(secret);
  });
});
