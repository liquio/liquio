import { QueryTypes } from 'sequelize';

import { END_SEPARATOR, RECORD_SEPARATOR, REGISTER_SEPARATOR, formatEndMark } from '../src/lib/register_stream_format';
import { TestHarness } from './test-harness';

const REGISTER_ID = 7400;

interface Snapshot {
  registers: object[];
  keys: object[];
  records: Record<string, unknown>[];
}

interface Answer {
  created: { registers: number[]; keys: number[]; records: string[] };
  updated: { registers: number[]; keys: number[]; records: string[] };
  deleted: { registers: number[]; keys: number[]; records: string[] };
  failed: { keys: object[]; records: object[] };
  clearRecordsSkipped: boolean;
}

const recordId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const fileOf = (structure: object, records: object[] = []) =>
  JSON.stringify(structure) +
  REGISTER_SEPARATOR +
  records.map((record) => RECORD_SEPARATOR + JSON.stringify(record)).join('') +
  formatEndMark(records.length);

const multipart = (boundary: string, payload: string) =>
  `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.dat"\r\nContent-Type: application/octet-stream\r\n\r\n${payload}\r\n--${boundary}--\r\n`;

describe('Register stream export and import', () => {
  let h: TestHarness;
  const auth = 'Basic dGVzdDp0ZXN0LXBhc3MtMTIzNA==';
  let savedTrusted: string[];

  // POST /keys does not take an ID.
  let parentKeyId: number;
  let childKeyId: number;
  let encryptedKeyId: number;

  const api = () => h.request();

  const select = <T extends object>(sql: string, replacements: Record<string, unknown> = {}) =>
    h.getDb().query<T>(sql, { replacements, type: QueryTypes.SELECT });

  const snapshot = async (registerId = REGISTER_ID): Promise<Snapshot> => ({
    registers: await select('SELECT id, name, description, parent_id, meta FROM registers WHERE id = :registerId', { registerId }),
    keys: await select(
      `SELECT id, register_id, name, description, schema, parent_id, meta, to_string, to_search_string, to_export, access_mode, is_encrypted
       FROM keys WHERE register_id = :registerId ORDER BY id`,
      { registerId },
    ),
    records: await select<Record<string, unknown>>(
      `SELECT id, register_id, key_id, data, meta, allow_tokens, signature, search_string, search_string_2, search_string_3, is_encrypted
       FROM records WHERE register_id = :registerId ORDER BY id`,
      { registerId },
    ),
  });

  /** The import takes these from the request, not from the file. */
  const restorableMeta = (meta: unknown) =>
    Object.fromEntries(Object.entries(meta).filter(([name]) => !['user', 'person', 'historyMeta'].includes(name)));

  /** Records without what differs between two encryptions of one value, and without what the import does not restore. */
  const comparable = async (current: Snapshot) => ({
    ...current,
    records: current.records.map((record) => ({
      ...record,
      meta: restorableMeta(record.meta),
      ...(record.is_encrypted ? { data: 'encrypted' } : {}),
    })),
  });

  const wipe = async () => {
    const replacements = { registerId: REGISTER_ID };
    await h.getDb().query('DELETE FROM records WHERE register_id = :registerId', { replacements });
    await h.getDb().query('UPDATE keys SET parent_id = NULL WHERE register_id = :registerId', { replacements });
    await h.getDb().query('DELETE FROM keys WHERE register_id = :registerId', { replacements });
    await h.getDb().query('DELETE FROM registers WHERE id = :registerId', { replacements });
    await h.clearRedisCache();
  };

  const post = (path: string, body: object) => api().post(path).set('Authorization', auth).send(body).expect(200);

  const createKey = async (extra: object = {}): Promise<number> =>
    (
      await post('/keys', {
        registerId: REGISTER_ID,
        name: 'key',
        description: 'a key',
        schema: { type: 'object', properties: { f: { type: 'string' } } },
        meta: { isTest: true },
        toString: '(record) => record.data.f',
        toSearchString: '(record) => record.data.f',
        toExport: '(record) => record.data',
        ...extra,
      })
    ).body.data.id;

  const createRecord = async (keyId: number, data: object): Promise<string> =>
    (await post('/records', { registerId: REGISTER_ID, keyId, data })).body.data.id;

  const exportFile = async (): Promise<string> =>
    (await api().get(`/registers/${REGISTER_ID}/stream-export?with_data=true`).set('Authorization', auth).expect(200)).text;

  const send = (body: string, query = '', contentType = 'application/octet-stream') =>
    api().post(`/registers/stream-import${query}`).set('Authorization', auth).set('Content-Type', contentType).send(body);

  const importFile = async (body: string, query = '', contentType?: string): Promise<Answer> =>
    (await send(body, query, contentType).expect(200)).body.data;

  const expectNoFailures = (answer: Answer) => {
    expect(answer.failed).toEqual({ keys: [], records: [] });
    expect(answer.clearRecordsSkipped).toBe(false);
  };

  const fill = async () => {
    // POST /registers does not take an ID.
    await h.getDb().query(
      `INSERT INTO registers (id, name, description, meta, created_by, updated_by, created_at, updated_at)
       VALUES (:registerId, 'round trip', 'all fields', '{"group":"a"}', 'test', 'test', now(), now())`,
      { replacements: { registerId: REGISTER_ID } },
    );
    parentKeyId = await createKey({
      toSearchString: '(record) => [record.data.f, record.data.g, record.data.h]',
      schema: { type: 'object', properties: { f: { type: 'string' }, g: { type: 'string' }, h: { type: 'string' } } },
    });
    childKeyId = await createKey({ parentId: parentKeyId });
    encryptedKeyId = await createKey({ isEncrypted: true });
    await h.clearRedisCache();

    const first = await createRecord(parentKeyId, { f: 'Alpha', g: 'Beta', h: 'Gamma' });
    const second = await createRecord(childKeyId, { f: 'Привіт 😀 { } }{ ' + REGISTER_SEPARATOR + RECORD_SEPARATOR + END_SEPARATOR });
    const secret = await createRecord(encryptedKeyId, { f: 'top secret' });
    await h.getDb().query('UPDATE records SET signature = :signature, allow_tokens = ARRAY[:token] WHERE id = :id', {
      replacements: { signature: 'signature-value', token: 'token-a', id: second },
    });
    await h.getDb().query('UPDATE keys SET access_mode = :mode WHERE id = :id', { replacements: { mode: 'read_only', id: childKeyId } });
    await h.clearRedisCache();
    return { first, second, secret };
  };

  beforeAll(async () => {
    h = new TestHarness();
    await h.setup({ useDatabase: true, useRedis: true });
    await h.setupFixtures();
    savedTrusted = h.getConfig().auth.trustedCallers || [];
    h.getConfig().auth.trustedCallers = ['test'];
  }, 120000);

  afterAll(async () => {
    h.getConfig().auth.trustedCallers = savedTrusted;
    await h.teardown();
  });

  describe('round trip', () => {
    let ids: { first: string; second: string; secret: string };
    let original: Snapshot;
    let file: string;

    beforeAll(async () => {
      await wipe();
      ids = await fill();
      original = await snapshot();
      file = await exportFile();
    }, 30000);

    const restore = async (body = file, contentType?: string) => {
      await wipe();
      return importFile(body, '', contentType);
    };

    it('restores every field of the register, keys and records', async () => {
      const answer = await restore();

      expectNoFailures(answer);
      expect(answer.created.registers).toEqual([REGISTER_ID]);
      expect(answer.created.keys.sort()).toEqual([parentKeyId, childKeyId, encryptedKeyId]);
      expect(answer.created.records.sort()).toEqual([ids.first, ids.second, ids.secret].sort());
      expect(await comparable(await snapshot())).toEqual(await comparable(original));
    });

    const findByEachSearchString = async () => {
      const found: Record<string, string[]> = {};
      for (const query of ['search=alpha', 'search_2=beta', 'search_3=gamma']) {
        const r = await api().get(`/records?key_id=${parentKeyId}&${query}`).set('Authorization', auth).expect(200);
        found[query] = r.body.data.map((record: { id: string }) => record.id);
      }
      return found;
    };

    it('finds the records by each search string', async () => {
      const expected = { 'search=alpha': [ids.first], 'search_2=beta': [ids.first], 'search_3=gamma': [ids.first] };
      // The second and third strings of the fixture record are stored as the key function returns them.
      expect(await findByEachSearchString()).toEqual(expected);

      await restore();

      expect(await findByEachSearchString()).toEqual(expected);
    });

    it('encrypts the records of an encrypted key, on creation and on update', async () => {
      await restore();

      const expectEncrypted = async () => {
        const [row] = await select<{ data: string; is_encrypted: boolean }>('SELECT data::text AS data, is_encrypted FROM records WHERE id = :id', {
          id: ids.secret,
        });
        expect(row.is_encrypted).toBe(true);
        expect(row.data).toContain('$encrypted');
        expect(row.data).not.toContain('top secret');
        const r = await api().get(`/records/${ids.secret}`).set('Authorization', auth).expect(200);
        expect(r.body.data.data).toEqual({ f: 'top secret' });
      };

      await expectEncrypted();
      expectNoFailures(await importFile(file));
      await expectEncrypted();
    });

    it.each([
      ['a WebKit multipart boundary', '----WebKitFormBoundaryXyZ'],
      ['another multipart boundary', 'plain-boundary-123'],
      ['a raw body', undefined],
    ])('gives the same result for %s', async (_name, boundary) => {
      const answer = boundary ? await restore(multipart(boundary, file), `multipart/form-data; boundary=${boundary}`) : await restore();

      expectNoFailures(answer);
      expect(answer.created.records).toHaveLength(3);
      expect(await comparable(await snapshot())).toEqual(await comparable(original));
    });

    it('imports 3000 records, then updates them all without deleting any', async () => {
      const bulkKeyId = await createKey();
      await h.getDb().query(
        `INSERT INTO records (id, register_id, key_id, data, meta, allow_tokens, search_string, created_by, updated_by, created_at, updated_at)
         SELECT gen_random_uuid(), :registerId, :keyId, jsonb_build_object('f', 'v' || g), '{}', '{}', 'v' || g, 'test', 'test', now(), now()
         FROM generate_series(1, 3000) g`,
        { replacements: { registerId: REGISTER_ID, keyId: bulkKeyId } },
      );
      const bulk = await exportFile();
      await wipe();

      const created = await importFile(bulk);
      const updated = await importFile(bulk, '?clear_records=true');

      expectNoFailures(created);
      expect(created.created.records).toHaveLength(3003);
      expectNoFailures(updated);
      expect(updated.updated.records).toHaveLength(3003);
      expect(updated.deleted.records).toEqual([]);
      expect((await snapshot()).records).toHaveLength(3003);
    }, 180000);
  });

  describe('existing data', () => {
    let ids: { first: string; second: string; secret: string };
    let file: string;

    beforeAll(async () => {
      await wipe();
      ids = await fill();
      file = await exportFile();
    }, 30000);

    it('deletes only the record that is not in the file with clear_records', async () => {
      const extra = await createRecord(parentKeyId, { f: 'extra', g: 'e', h: 'e' });

      const answer = await importFile(file, '?clear_records=true');

      expectNoFailures(answer);
      expect(answer.deleted.records).toEqual([extra]);
      expect((await snapshot()).records.map(({ id }) => id)).toEqual([ids.first, ids.second, ids.secret].sort());
    });

    it('replaces the tokens, signature and search strings of an existing record', async () => {
      const before = await snapshot();
      await h
        .getDb()
        .query(`UPDATE records SET allow_tokens = '{other}', signature = 'other', search_string = 'x', search_string_2 = 'stale' WHERE id = :id`, {
          replacements: { id: ids.second },
        });
      await h.getDb().query(`UPDATE records SET allow_tokens = '{other}', signature = 'other' WHERE id = :id`, { replacements: { id: ids.first } });

      expectNoFailures(await importFile(file));

      expect(await comparable(await snapshot())).toEqual(await comparable(before));
    });

    it('deletes nothing when the file has no records', async () => {
      const before = await snapshot();
      const structure = JSON.parse(file.slice(0, file.indexOf(REGISTER_SEPARATOR)));

      const answer = await importFile(fileOf(structure), '?clear_records=true');

      expect(answer.deleted.records).toEqual([]);
      expect(answer.clearRecordsSkipped).toBe(true);
      expect((await snapshot()).records).toEqual(before.records);
    });
  });

  describe('errors', () => {
    let before: Snapshot;
    let file: string;

    const struct = (extra: object = {}, keys?: object[]) => ({
      id: REGISTER_ID,
      name: 'changed',
      description: 'changed',
      meta: {},
      keys: { data: keys ?? [{ id: parentKeyId, registerId: REGISTER_ID, name: 'changed', description: 'd', schema: {} }] },
      ...extra,
    });
    const record = (extra: object = {}) => ({
      id: recordId(1),
      registerId: REGISTER_ID,
      keyId: parentKeyId,
      data: { f: 'new' },
      ...extra,
    });

    beforeAll(async () => {
      await wipe();
      await fill();
      file = await exportFile();
      before = await snapshot();
    }, 30000);

    afterEach(async () => {
      expect(await snapshot()).toEqual(before);
      await api().get('/test/ping').set('Authorization', auth).expect(200);
    });

    const lastRecordStart = () => file.lastIndexOf(RECORD_SEPARATOR + '{');
    const damaged: [string, () => string][] = [
      [
        'cut inside record 2',
        () => file.slice(0, file.indexOf(RECORD_SEPARATOR + '{', file.indexOf(RECORD_SEPARATOR + '{') + 1) + RECORD_SEPARATOR.length + 20),
      ],
      ['cut between two records', () => file.slice(0, lastRecordStart())],
      ['cut inside the end mark', () => file.slice(0, -3)],
      ['with a wrong record count', () => file.replace(formatEndMark(3), formatEndMark(2))],
      ['with undefined separators', () => file.split(REGISTER_SEPARATOR)[0] + 'undefined{"id":1}'],
    ];

    it.each(damaged)('answers 400 to a file %s, also with clear_records', async (_name, body) => {
      for (const query of ['', '?clear_records=true']) {
        const r = await send(body(), query).expect(400);
        expect(r.body.error.message).toMatch(/^Import file is damaged: /);
      }
    });

    it('answers 413 to an upload over the limit', async () => {
      const server = h.getConfig().server;
      const limit = server.maxBulkBodySize;
      server.maxBulkBodySize = '1kb';
      try {
        const r = await send('x'.repeat(2048)).expect(413);
        expect(r.headers.connection).toBe('close');
      } finally {
        server.maxBulkBodySize = limit;
      }
    });

    it('answers 415 to a JSON body', async () => {
      await send('{"id":1}', '', 'application/json').expect(415);
    });

    it('answers 400 to an empty body', async () => {
      await send('').expect(400);
    });

    it.each([
      ['a record of another register', () => fileOf(struct(), [record({ registerId: 1 })])],
      ['a record of a key that is not in the file', () => fileOf(struct(), [record({ keyId: 1 })])],
      ['a key of another register', () => fileOf(struct({}, [{ id: parentKeyId, registerId: 1 }]))],
      [
        'cyclic key parents',
        () =>
          fileOf(
            struct({}, [
              { id: parentKeyId, parentId: childKeyId },
              { id: childKeyId, parentId: parentKeyId },
            ]),
          ),
      ],
      ['no keys.data', () => fileOf(struct({ keys: {} }))],
    ])('answers 400 to a file with %s', async (_name, body) => {
      await send(body()).expect(400);
    });

    it('answers 400 when the register parent does not exist', async () => {
      const r = await send(fileOf(struct({ parentId: 999999 }), [record()])).expect(400);
      expect(r.body.error.message).toBe('Can not create or update register.');
    });

    it.each([
      ['no token', undefined],
      ['a wrong token', 'Basic d3Jvbmc6d3Jvbmc='],
    ])('answers 401 to %s', async (_name, token) => {
      const request = api().post('/registers/stream-import').set('Content-Type', 'application/octet-stream');
      if (token) request.set('Authorization', token);
      await request.send(fileOf(struct(), [record()])).expect(401);
    });
  });

  describe('failures of single keys and records', () => {
    beforeAll(async () => {
      await wipe();
      await fill();
    }, 30000);

    it('lists what could not be saved and deletes nothing', async () => {
      const before = await snapshot();
      const file = await exportFile();
      const structure = JSON.parse(file.slice(0, file.indexOf(REGISTER_SEPARATOR)));
      structure.keys.data.push({ id: 74009, registerId: REGISTER_ID, parentId: 999999, name: 'orphan', description: 'd', schema: {} });
      const bad = [
        { id: 'not-a-uuid', registerId: REGISTER_ID, keyId: parentKeyId, data: {} },
        { id: recordId(2), registerId: REGISTER_ID, keyId: 74009, data: {} },
      ];

      const answer = await importFile(fileOf(structure, bad), '?clear_records=true');

      expect(answer.failed.keys).toEqual([{ id: 74009, message: 'Can not create or update key.' }]);
      expect(answer.failed.records).toEqual([
        { id: 'not-a-uuid', keyId: parentKeyId, operation: 'save', message: 'Can not create or update record.' },
        { id: recordId(2), keyId: 74009, operation: 'save', message: 'Key was not imported.' },
      ]);
      expect(answer.clearRecordsSkipped).toBe(true);
      expect((await snapshot()).records).toEqual(before.records);
    });
  });

  describe('identity of the writes', () => {
    const header = Buffer.from(JSON.stringify({ userId: 'real-user', userName: 'Real Name' })).toString('base64');
    const person = { id: 'real-user', name: 'Real Name' };
    const historyMeta = { accessInfo: { userId: 'real-user', userName: 'Real Name', assertedBy: 'test' } };
    const forged = {
      person: { id: 'forged-user', name: 'Forged Name' },
      historyMeta: { accessInfo: { userId: 'forged-user', userName: 'Forged Name', assertedBy: 'forged-service' } },
    };
    const createdId = recordId(10);
    let ids: { first: string; second: string; secret: string };
    let file: string;

    beforeEach(async () => {
      await wipe();
      ids = await fill();
      const exported = await exportFile();
      const structure = JSON.parse(exported.slice(0, exported.indexOf(REGISTER_SEPARATOR)));
      // `first` is updated, `createdId` is created, the other records of the register are not in the file.
      const shared = { registerId: REGISTER_ID, keyId: parentKeyId, data: { f: 'new' }, meta: { ...forged, other: 'kept' }, ...forged };
      file = fileOf(structure, [
        { id: ids.first, ...shared },
        { id: createdId, ...shared },
      ]);
      await h.getDb().query('DELETE FROM history WHERE register_id = :registerId', { replacements: { registerId: REGISTER_ID } });
    }, 30000);

    afterEach(() => {
      h.getConfig().auth.trustedCallers = ['test'];
    });

    const importWithHeader = async (query = ''): Promise<Answer> => (await send(file, query).set('access-info', header).expect(200)).body.data;

    const storedMeta = async (id: string) =>
      (await select<{ meta: Record<string, unknown> }>('SELECT meta FROM records WHERE id = :id', { id }))[0].meta;

    const historyRows = (id: string, operation: string) =>
      select<{ person: object; meta: object }>(
        'SELECT person, meta FROM history WHERE record_id = :id AND operation = :operation ORDER BY created_at DESC',
        { id, operation },
      );

    const expectNothingForged = async () => {
      const stored = [
        ...(await select('SELECT meta FROM records WHERE register_id = :registerId', { registerId: REGISTER_ID })),
        ...(await select('SELECT person, meta FROM history WHERE register_id = :registerId', { registerId: REGISTER_ID })),
      ];
      expect(JSON.stringify(stored)).not.toMatch(/forged/i);
    };

    const expectWithoutIdentity = async () => {
      for (const [id, operation] of [
        [ids.first, 'update'],
        [createdId, 'create'],
      ]) {
        const meta = await storedMeta(id);
        expect(meta).not.toHaveProperty('person');
        expect(meta.historyMeta).toEqual({ accessInfo: {} });
        expect((await historyRows(id, operation))[0]).toEqual({ person: { id: null, name: null }, meta: { accessInfo: {} } });
      }
      await expectNothingForged();
    };

    it('stores the person and access info of the request, not of the file', async () => {
      const answer = await importWithHeader();

      expectNoFailures(answer);
      expect(answer.updated.records).toEqual([ids.first]);
      expect(answer.created.records).toEqual([createdId]);
      for (const [id, operation] of [
        [ids.first, 'update'],
        [createdId, 'create'],
      ]) {
        expect(await storedMeta(id)).toEqual(expect.objectContaining({ person, historyMeta, other: 'kept' }));
        expect((await historyRows(id, operation))[0]).toEqual({ person, meta: historyMeta });
      }
      await expectNothingForged();
    });

    it('records the person of the request for a deletion', async () => {
      const answer = await importWithHeader('?clear_records=true');

      expect(answer.deleted.records.sort()).toEqual([ids.second, ids.secret].sort());
      expect(await historyRows(ids.second, 'delete')).toEqual([{ person, meta: historyMeta }]);
    });

    it('stores no identity without access info', async () => {
      expectNoFailures(await importFile(file));

      await expectWithoutIdentity();
    });

    it('ignores the access info of an untrusted caller', async () => {
      h.getConfig().auth.trustedCallers = [];

      expectNoFailures(await importWithHeader());

      await expectWithoutIdentity();
    });

    it('restores the other meta fields of a record', async () => {
      await h.getDb().query('UPDATE records SET meta = CAST(CAST(meta AS jsonb) || CAST(:extra AS jsonb) AS json) WHERE id = :id', {
        replacements: { extra: JSON.stringify({ source: { system: 'a' }, tags: ['b'] }), id: ids.first },
      });
      await h.clearRedisCache();
      const exported = await exportFile();
      const before = await storedMeta(ids.first);
      await wipe();

      expectNoFailures(await importFile(exported));

      const after = await storedMeta(ids.first);
      expect(after).toEqual(expect.objectContaining({ source: { system: 'a' }, tags: ['b'] }));
      expect(restorableMeta(after)).toEqual(restorableMeta(before));
    });
  });

  describe('authors of the register and keys', () => {
    const header = Buffer.from(JSON.stringify({ userId: 'real-user', userName: 'Real Name' })).toString('base64');
    const caller = { userId: 'real-user', name: 'Real Name' };
    const forged = {
      createdByPerson: { userId: 'forged-creator', name: 'Forged Creator' },
      updatedByPerson: { userId: 'forged-editor', name: 'Forged Editor' },
    };
    const stored = {
      createdByPerson: { userId: 'stored-creator', name: 'Stored Creator' },
      updatedByPerson: { userId: 'stored-editor', name: 'Stored Editor' },
    };
    let file: string;

    beforeEach(async () => {
      await wipe();
      await fill();
      const exported = await exportFile();
      const structure = JSON.parse(exported.slice(0, exported.indexOf(REGISTER_SEPARATOR)));
      for (const item of [structure, ...structure.keys.data]) item.meta = { ...item.meta, ...forged };
      file = fileOf(structure);
    }, 30000);

    afterEach(() => {
      h.getConfig().auth.trustedCallers = ['test'];
    });

    const storeAuthors = async () => {
      for (const [table, column] of [
        ['registers', 'id'],
        ['keys', 'register_id'],
      ]) {
        await h
          .getDb()
          .query(`UPDATE ${table} SET meta = CAST(CAST(meta AS jsonb) || CAST(:stored AS jsonb) AS json) WHERE ${column} = :registerId`, {
            replacements: { stored: JSON.stringify(stored), registerId: REGISTER_ID },
          });
      }
      await h.clearRedisCache();
    };

    const storedMetas = async () => {
      const { registers, keys } = await snapshot();
      return [...registers, ...keys].map((row) => (row as { meta: Record<string, unknown> }).meta);
    };

    const fixtureMeta = [{ group: 'a' }, { isTest: true }, { isTest: true }, { isTest: true }];

    it.each([
      ['a trusted caller', true, ['test'], { createdByPerson: caller }, { createdByPerson: stored.createdByPerson, updatedByPerson: caller }],
      ['a caller without access info', false, ['test'], {}, { createdByPerson: stored.createdByPerson }],
      ['an untrusted caller', true, [], {}, { createdByPerson: stored.createdByPerson }],
    ])('takes them from the request and the database for %s', async (_name, hasHeader, trustedCallers, onCreate, onUpdate) => {
      h.getConfig().auth.trustedCallers = trustedCallers;
      const importAuthored = async () => {
        const request = send(file);
        if (hasHeader) request.set('access-info', header);
        expectNoFailures((await request.expect(200)).body.data);
      };

      await storeAuthors();
      await importAuthored();
      expect(await storedMetas()).toEqual(fixtureMeta.map((meta) => ({ ...meta, ...onUpdate })));

      await wipe();
      await importAuthored();
      expect(await storedMetas()).toEqual(fixtureMeta.map((meta) => ({ ...meta, ...onCreate })));
    });
  });

  describe('access rules', () => {
    const scopedToken = `Basic ${Buffer.from('scoped:scoped-secret').toString('base64')}`;
    let keyId: number;
    let hiddenRecordId: string;

    beforeAll(async () => {
      await wipe();
      await h.getDb().query(
        `INSERT INTO registers (id, name, description, meta, created_by, updated_by, created_at, updated_at)
         VALUES (:registerId, 'access', 'access rules', '{}', 'test', 'test', now(), now())`,
        { replacements: { registerId: REGISTER_ID } },
      );
      keyId = await createKey();
      await h.clearRedisCache();
      await createRecord(keyId, { f: 'public' });
      hiddenRecordId = await createRecord(keyId, { f: 'hidden' });
      await h.getDb().query('UPDATE records SET allow_tokens = ARRAY[:token] WHERE id = :id', {
        replacements: { token: 'foreign-token', id: hiddenRecordId },
      });
      await h.clearRedisCache();
    }, 30000);

    afterEach(() => {
      h.getConfig().auth.trustedCallers = ['test'];
      h.getConfig().auth.strict = false;
    });

    it('keeps a record hidden from the exporter when its file is imported with clear_records', async () => {
      h.getConfig().auth.trustedCallers = [];
      const before = await snapshot();
      const file = await exportFile();
      expect(file).not.toContain(hiddenRecordId);

      const answer = await importFile(file, '?clear_records=true');

      expect(answer.failed).toEqual({ keys: [], records: [] });
      expect(answer.deleted.records).toEqual([]);
      expect(answer.clearRecordsSkipped).toBe(true);
      expect((await snapshot()).records.map(({ id }) => id)).toEqual(before.records.map(({ id }) => id));
    });

    it('requires a trusted caller in strict mode', async () => {
      const file = await exportFile();
      const before = await snapshot();
      h.getConfig().auth.strict = true;
      h.getConfig().auth.trustedCallers = [];

      const refused = await send(file).expect(403);
      expect(refused.body.error.details.reason).toBe('destructive-route-requires-trusted-caller');
      expect(await snapshot()).toEqual(before);

      h.getConfig().auth.trustedCallers = ['test'];
      expectNoFailures(await importFile(file));
    });

    it('refuses a caller limited to certain keys, whatever key_id it sends', async () => {
      const { auth: config } = h.getConfig();
      const { servicePermissions, tokens } = config;
      config.tokens = [...tokens, scopedToken];
      config.servicePermissions = { scoped: { routes: ['POST /registers/stream-import'], keys: [keyId] } };
      try {
        const otherKey = { id: 74010, registerId: REGISTER_ID, name: 'other', description: 'd', schema: {} };
        const file = fileOf({ id: REGISTER_ID, name: 'changed', description: 'd', keys: { data: [otherKey] } });
        const before = await snapshot();

        const refused = await api()
          .post(`/registers/stream-import?key_id=${keyId}`)
          .set('Authorization', scopedToken)
          .set('Content-Type', 'application/octet-stream')
          .send(file)
          .expect(403);

        expect(refused.body.error.details.reason).toBe('key-not-allowed');
        expect(await snapshot()).toEqual(before);
      } finally {
        config.tokens = tokens;
        config.servicePermissions = servicePermissions;
      }
    });
  });
});
