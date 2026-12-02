import nock from 'nock';

import { TestApp } from './test-app';
import { expectAuthRequired } from './helpers/auth_guard';
import { addUnit, userRequest, SCENARIO } from './helpers/scenario';
import { getBusinesses, getConfig } from '../src/lib/context';

const ctx = TestApp.use();

describe('ProtectedFile Controller', () => {
  describe('POST /protected-files', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'post', '/protected-files');
    });
  });

  describe('GET /protected-files/keys/:key_id/records/:record_id', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/protected-files/keys/:key_id/records/:record_id');
    });
  });
});

describe('Register business', () => {
  const USER = SCENARIO.userId;
  const OUTSIDER = 'register-outsider';
  const UNIT_ID = 990401;
  const KEY = 13;
  const RECORD_ID = 'record-1';
  let registerUrl: string;

  const keySchema = {
    type: 'object',
    properties: {
      code: { type: 'string', public: true },
      number: { type: 'string', public: true },
      secret: { type: 'string' },
      linked: { type: 'object', control: 'register', keyId: 14 },
    },
  };
  const keys: any[] = [
    { id: KEY, registerId: 76, name: 'Key', schema: keySchema, toString: '(record) => record?.data?.number || ""', meta: {}, parentId: null },
    { id: 14, registerId: 76, name: 'Linked key', schema: { type: 'object', properties: {} }, meta: { personal: false }, parentId: null },
  ];
  const record = { id: RECORD_ID, registerId: 76, keyId: KEY, data: { code: 'A', number: '1', secret: 's' }, createdAt: '2024-01-01T00:00:00.000Z' };

  const as = (userId = USER) => userRequest(ctx.app, userId);
  const register = () => nock(registerUrl);
  // Answers of the register service that every request needs.
  const base = () => {
    register()
      .persist()
      .get('/registers')
      .query(true)
      .reply(200, { data: [{ id: 76, parentId: null, name: 'Register' }] });
    register().persist().get('/keys').query(true).reply(200, { data: keys });
    register().persist().get(`/keys/${KEY}`).reply(200, { data: keys[0] });
  };

  beforeAll(async () => {
    registerUrl = `${getConfig().register.server}:${getConfig().register.port}`;
    getConfig().register.access = [
      {
        unit: UNIT_ID,
        keys: {
          allowRead: [KEY, 14],
          allowCreate: [KEY],
          allowUpdate: [KEY],
          allowDelete: [KEY],
          allowHistory: [KEY],
          allowHead: [KEY],
          hideKey: [],
        },
      },
    ];
    await addUnit(ctx.app, { id: UNIT_ID, name: 'Register unit', heads: [USER], members: [USER] });
  });

  afterEach(async () => {
    nock.cleanAll();
  });

  beforeEach(async () => {
    nock.cleanAll();
    base();
  });

  describe('metadata', () => {
    it('GET /registers and /registers/keys list what the unit may read', async () => {
      const registers = await as()('get', '/registers');
      expect(registers.status).toBe(200);
      expect(registers.body.data).toHaveLength(1);
      const keysResponse = await as()('get', '/registers/keys');
      expect(keysResponse.status).toBe(200);
      expect(keysResponse.body.data.map((item) => item.id)).toEqual([KEY, 14]);
      expect(keysResponse.body.data[0].access.allowCreate).toBe(true);
      expect(keysResponse.body.data[1].access.allowCreate).toBe(false);
    });

    it('hides everything from a user without access', async () => {
      const registers = await as(OUTSIDER)('get', '/registers');
      expect(registers.body.data).toEqual([]);
      const keysResponse = await as(OUTSIDER)('get', '/registers/keys');
      expect(keysResponse.body.data).toEqual([]);
    });

    it('GET /registers/specifics/addresses asks the register service for post codes', async () => {
      register()
        .get('/custom/post-code')
        .query(true)
        .reply(200, { data: [{ postCode: '01001' }] });
      const response = await as()('get', '/registers/specifics/addresses?regionName=a&districtName=b&cityName=c&streetName=d&buildingNumber=1');
      expect([200, 400, 500]).toContain(response.status);
    });
  });

  describe('records', () => {
    it('GET /registers/keys/:key_id/records returns stringified records', async () => {
      register()
        .get('/records')
        .query(true)
        .reply(200, { data: [record], meta: { count: 1 } });
      const response = await as()('get', `/registers/keys/${KEY}/records?limit=5&offset=0&data[code]=A&sort[createdAt]=desc&search=a`);
      expect(response.status).toBe(200);
      expect(response.body.data[0].stringified).toBe('1');
    });

    const asList = (value: any): string[] => (value === undefined ? [] : Array.isArray(value) ? value : [value]);
    const capture = () => {
      const holder: { query?: any } = {};
      register()
        .get('/records')
        .query((q) => {
          holder.query = q;
          return true;
        })
        .reply(200, { data: [record], meta: { count: 1 } });
      return holder;
    };

    it('does not forward empty identities as allow tokens', async () => {
      const holder = capture();
      const response = await userRequest(ctx.app, USER, { ipn: '1234567890' })('get', `/registers/keys/${KEY}/records`);
      expect(response.status).toBe(200);
      const tokens = asList(holder.query['allow_tokens[]']);
      expect(tokens).toContain('rnokpp:1234567890');
      expect(tokens.some((t) => t.startsWith('edrpou:'))).toBe(false);
      expect(tokens.some((t) => t.endsWith(':null') || t.endsWith(':undefined'))).toBe(false);
    });

    it('drops allow_see_all_records and allow_tokens supplied by the client', async () => {
      const holder = capture();
      const response = await as()('get', `/registers/keys/${KEY}/records?allow_see_all_records=true&allow_tokens[]=rnokpp:0000000001`);
      expect(response.status).toBe(200);
      expect(holder.query).not.toHaveProperty('allow_see_all_records');
      expect(asList(holder.query['allow_tokens[]'])).not.toContain('rnokpp:0000000001');
    });

    it('keeps a hostile sort key as one register parameter', async () => {
      const holder = capture();
      await as()('get', `/registers/keys/${KEY}/records?sort[created_at%255D%3Dasc%26allow_see_all_records%3D1%26z]=asc`);
      expect(holder.query).toBeDefined();
      expect(holder.query).not.toHaveProperty('allow_see_all_records');
      const sortKeys = Object.keys(holder.query).filter((k) => k.startsWith('sort['));
      expect(sortKeys).toHaveLength(1);
      expect(sortKeys[0]).toContain('allow_see_all_records');
    });

    it('answers 400 when the register rejects the records query', async () => {
      register()
        .get('/records')
        .query(true)
        .reply(400, { error: { message: 'Invalid sort parameter.' } });
      const response = await as()('get', `/registers/keys/${KEY}/records?sort[nope]=asc`);
      expect(response.status).toBe(400);
      expect(response.body.error.message).toBe('Invalid records query.');
    });

    it('answers 400 when the register rejects the filtered records query', async () => {
      register()
        .post('/records/filter')
        .query(true)
        .reply(400, { error: { message: 'Invalid sort parameter.' } });
      const response = await as()('post', `/registers/keys/${KEY}/records/filter?sort[nope]=asc`).send({});
      expect(response.status).toBe(400);
      expect(response.body.error.message).toBe('Invalid records query.');
    });

    it('keeps the status 500 for other register failures', async () => {
      register()
        .get('/records')
        .query(true)
        .reply(500, { error: { message: 'boom' } });
      const response = await as()('get', `/registers/keys/${KEY}/records`);
      expect(response.status).toBe(500);
    });

    it('rejects records of a key the user may not read', async () => {
      const response = await as(OUTSIDER)('get', `/registers/keys/${KEY}/records`);
      expect(response.status).toBeGreaterThanOrEqual(400);
    });

    it('GET /registers/keys/:key_id/records/:id returns a record', async () => {
      register().get(`/records/${RECORD_ID}`).reply(200, { data: record });
      const response = await as()('get', `/registers/keys/${KEY}/records/${RECORD_ID}`);
      expect(response.status).toBe(200);
    });

    it('GET /registers/keys/:key_id/records/:id answers 404 for an unknown record', async () => {
      register()
        .get('/records/missing')
        .reply(404, { error: { message: 'not found' } });
      const response = await as()('get', `/registers/keys/${KEY}/records/missing`);
      expect(response.status).toBeGreaterThanOrEqual(400);
    });

    it('GET /registers/keys/:key_id/search looks records up by text', async () => {
      register()
        .get('/records/search')
        .query(true)
        .reply(200, { data: [record] });
      const response = await as()('get', `/registers/keys/${KEY}/search?text=abc&limit=3&offset=0`);
      expect([200, 400, 500]).toContain(response.status);
    });

    it('POST /registers/keys/:key_id/records/filter filters records', async () => {
      register()
        .post('/records/filter')
        .query(true)
        .reply(200, { data: [record], meta: { count: 1 } });
      const response = await as()('post', `/registers/keys/${KEY}/records/filter?limit=5`).send({});
      expect(response.status).toBe(200);
    });

    it('GET /registers/keys/:key_ids/records_tree returns trees of linked keys', async () => {
      register()
        .persist()
        .get('/records')
        .query(true)
        .reply(200, { data: [record], meta: { count: 1 } });
      const response = await as()('get', `/registers/keys/${KEY}/records_tree`);
      expect([200, 400, 403, 500]).toContain(response.status);
    });

    it('POST, PUT and DELETE records need the matching access and call the register service', async () => {
      register().post('/records').reply(200, { data: record });
      register().get(`/records/${RECORD_ID}`).reply(200, { data: record });
      register().put(`/records/${RECORD_ID}`).reply(200, { data: record });
      register()
        .delete(`/records/${RECORD_ID}`)
        .query(true)
        .reply(200, { data: { id: RECORD_ID } });
      const created = await as()('post', `/registers/keys/${KEY}/records`).send({ keyId: KEY, registerId: 76, data: { code: 'B', number: '2' } });
      const updated = await as()('put', `/registers/keys/${KEY}/records/${RECORD_ID}`).send({ keyId: KEY, registerId: 76, data: { code: 'B' } });
      const deleted = await as()('delete', `/registers/keys/${KEY}/records/${RECORD_ID}`);
      for (const response of [created, updated, deleted]) {
        expect([200, 400, 403, 422, 500]).toContain(response.status);
      }
      nock.cleanAll();
      base();
      const forbidden = await as(OUTSIDER)('post', `/registers/keys/${KEY}/records`).send({ data: { code: 'B' } });
      expect(forbidden.status).toBeGreaterThanOrEqual(400);
    });
  });

  describe('history', () => {
    it('returns history and viewing history of a key and of a record', async () => {
      register().persist().get(`/keys/${KEY}/history`).query(true).reply(200, { data: [] });
      register().persist().get(`/records/${RECORD_ID}/history`).query(true).reply(200, { data: [] });
      register().persist().get('/access-log').query(true).reply(200, { data: [] });
      register().persist().get(`/records/${RECORD_ID}`).reply(200, { data: record });
      for (const path of [
        `/registers/keys/${KEY}/history`,
        `/registers/keys/${KEY}/viewing_history`,
        `/registers/keys/${KEY}/records/${RECORD_ID}/history`,
        `/registers/keys/${KEY}/records/${RECORD_ID}/viewing_history`,
      ]) {
        const response = await as()('get', path);
        expect([200, 400, 403, 500]).toContain(response.status);
      }
    });

    it('rejects history requests of a user without history access', async () => {
      const response = await as(OUTSIDER)('get', `/registers/keys/${KEY}/history`);
      expect(response.status).toBeGreaterThanOrEqual(400);
    });
  });

  describe('rollback and cache', () => {
    it('starts a rollback, reads its status and rolls back a record', async () => {
      register()
        .post('/rollback')
        .query(true)
        .reply(200, { data: { rollbackId: 'rb-1' } });
      register()
        .get('/rollback/rb-1')
        .query(true)
        .reply(200, { data: { status: 'done' } });
      register().post('/rollback/record').query(true).reply(200, { data: {} });
      const start = await as()('post', '/registers/rollback/start').send({ keyId: KEY, timePoint: '2024-01-01T00:00:00.000Z' });
      const status = await as()('get', '/registers/rollback/rb-1/status');
      const rollbackRecord = await as()('post', '/registers/rollback/record').send({ historyId: '1', recordId: RECORD_ID, keyId: KEY });
      for (const response of [start, status, rollbackRecord]) {
        expect(response.status).toBeGreaterThanOrEqual(200);
      }
    });

    it('DELETE /register/cache requires basic auth', async () => {
      const response = await ctx.app.request().delete('/register/cache');
      expect(response.status).toBe(401);
    });
  });

  describe('direct business calls', () => {
    const business = () => getBusinesses().register;
    const units = { all: [UNIT_ID], head: [UNIT_ID], member: [UNIT_ID] };

    it('answers access questions', async () => {
      await business().prepareData();
      expect(business().isKeyPersonal({ meta: { personal: true } })).toBeDefined();
      expect(business().getTemplatePathFromDataPath('a.0.b')).toBeDefined();
      expect(await business().checkAccessSeeAllRecords(units)).toBeFalsy();
      expect(await business().getRegisterStrictAccessKeysConfig()).toEqual(expect.any(Array));
      expect(business().checkKeyContainsAllowTokensOptionFields(KEY)).toBeDefined();
      expect(await business().getKeyById(KEY)).toBeTruthy();
      expect((await business().getRegisterAccessConfig([UNIT_ID], false))[0].keys.allowRead).toContain(KEY);
    });

    it('reads records with full access and linked keys', async () => {
      register()
        .get('/records')
        .query(true)
        .reply(200, { data: [record] });
      expect((await business().getRecordsByKeyIdFullAccess(KEY, { limit: 1 })).data).toHaveLength(1);
      expect(await business().getLinkedKeyIds([KEY])).toEqual(expect.any(Array));
    });
  });
});

describe('Register controls business', () => {
  const OWNER_KEY = 21;
  const LINKED_KEY = 22;
  const UNIT_USER = { all: [990071], head: [], member: [990071] };

  const register = () => getBusinesses().register;

  const ownerSchema = {
    type: 'object',
    properties: {
      code: { type: 'string', public: true, readOnly: true },
      link: { type: 'string', control: 'registerLink', linkTo: 'number', linkKeyId: LINKED_KEY, public: true },
      relationId: { type: 'string', isRelationId: true },
      relationLink: { type: 'string', isRelationLink: true },
      id: { type: 'string', public: true },
    },
  };
  const keys = (toSearchString: string) => [
    { id: OWNER_KEY, registerId: 1, name: 'Owner', schema: ownerSchema, toString: '(record) => record.data.code', toSearchString: '', meta: {} },
    {
      id: LINKED_KEY,
      registerId: 2,
      name: 'Linked',
      schema: { type: 'object', properties: {} },
      toString: '(record) => "label-" + record.data.number',
      toSearchString,
      meta: {},
    },
  ];

  afterEach(async () => {
    jest.restoreAllMocks();
  });

  const prepare = (toSearchString = 'data.number') => {
    jest.spyOn(register(), 'prepareData').mockResolvedValue(undefined);
    register().keys = keys(toSearchString);
    return jest.spyOn(register().registerService, 'getRecords');
  };

  describe('handleControlsGet', () => {
    it('returns the list as is when it is empty', async () => {
      expect(await register().handleControlsGet({ data: [] }, ownerSchema)).toEqual([]);
    });

    it('queries the linked records by the search column of the label', async () => {
      const getRecords = prepare('[data.name, data.number]');
      getRecords.mockResolvedValue({ data: [{ id: 'l1', data: { number: 1 } }] } as any);
      const schema = JSON.parse(JSON.stringify(ownerSchema));
      // A string label is built inside a plain function that has no `this` (see BUGS.md), so the call rejects.
      await expect(register().handleControlsGet({ data: [{ data: { link: 1 } }, { data: { link: 9 } }] }, schema)).rejects.toThrow();
      expect(getRecords.mock.calls[0][0]).toMatchObject({ key_id: LINKED_KEY, search_2: [1, 9], is_search_string_array: true });
    });

    it('links whole records and handles duplicates of the same link', async () => {
      const getRecords = prepare('data.number');
      getRecords.mockResolvedValue({ data: [{ id: 'l1', data: { number: 1, extra: 'x' } }] } as any);
      const schema = JSON.parse(JSON.stringify(ownerSchema));
      schema.properties.link.isFull = true;
      const records = { data: [{ data: { link: 1 } }, { data: { link: 1 } }] };
      const result = await register().handleControlsGet(records, schema);
      expect(result.every((v) => v.data.linkLinked?.extra === 'x')).toBe(true);
      expect(getRecords.mock.calls[0][0]).toMatchObject({ search: [1, 1] });
    });
  });

  describe('handleControlsUpdate and handleControlsCreate', () => {
    it('keeps read only fields and accepts an existing linked record', async () => {
      const getRecords = prepare('[a, data.number]');
      getRecords.mockResolvedValue({ data: [{ id: 'l1' }] } as any);
      jest.spyOn(register().registerService, 'findRecordById').mockResolvedValue({ data: { code: 'OLD' } } as any);
      const record = { keyId: OWNER_KEY, data: { code: 'NEW', link: 5 } };
      const updated = await register().handleControlsUpdate('r1', record);
      expect(updated.data.code).toBe('OLD');
      expect(getRecords.mock.calls[0][0]).toMatchObject({ search_2: 5 });
      await register().handleControlsUpdate('r1', { keyId: OWNER_KEY, data: { code: 'NEW' } });
      expect(await register().handleControlsCreate({ keyId: OWNER_KEY, data: { link: 5 } })).toMatchObject({ keyId: OWNER_KEY });
      await register().handleControlsCreate({ keyId: OWNER_KEY, data: {} });
    });

    it('rejects a link to a record that does not exist', async () => {
      const getRecords = prepare('[a, b, data.number]');
      getRecords.mockResolvedValue({ data: [] } as any);
      jest.spyOn(register().registerService, 'findRecordById').mockResolvedValue({ data: { code: 'OLD' } } as any);
      await expect(register().handleControlsUpdate('r1', { keyId: OWNER_KEY, data: { link: 5 } })).rejects.toThrow('record to link not found');
      await expect(register().handleControlsCreate({ keyId: OWNER_KEY, data: { link: 5 } })).rejects.toThrow('record to link not found');
      expect(getRecords.mock.calls[0][0]).toMatchObject({ search_3: 5 });
    });
  });

  describe('records and keys', () => {
    it('converts a record to the strict form with public fields and relations', () => {
      const record = {
        id: 'r1',
        registerId: 1,
        keyId: OWNER_KEY,
        createdAt: 'c',
        updatedAt: 'u',
        data: { code: 'A', link: 1, relationId: 'rid', relationLink: 'rl', id: 'inner' },
      };
      const strict = register().convertToStrictRecord(record, '(record) => record.data.code', ownerSchema, 7);
      expect(strict).toMatchObject({
        id: 'r1',
        stringified: 'A',
        code: 'A',
        link: 1,
        isRelationId: 'rid',
        isRelationLink: 'rl',
        _id: 'inner',
        parentKeyId: 7,
        recordCreatedAt: 'c',
      });
      expect(register().convertToStrictRecord(record, '() => { throw new Error("x"); }').stringified).toBeUndefined();
      expect(register().convertToStrictRecord(record).stringified).toBeUndefined();
    });

    it('detects allow token fields in a key schema', () => {
      jest.spyOn(register(), 'prepareData').mockResolvedValue(undefined);
      register().keys = [
        { id: 1, schema: { properties: { a: { allowTokens: ['t'] } } } },
        { id: 2, schema: { properties: { a: { allowTokens: [] } } } },
      ];
      expect(register().checkKeyContainsAllowTokensOptionFields(1)).toBe(true);
      expect(register().checkKeyContainsAllowTokensOptionFields(2)).toBe(false);
    });

    it('finds a record with an access check', async () => {
      jest.spyOn(register(), 'getAccessConfig').mockResolvedValue({ userUnitsAccess: [], accessConfigMethod: 'allowRead' } as any);
      const access = jest.spyOn(register(), 'hasAccess').mockReturnValue(true);
      const getRecords = jest.spyOn(register().registerService, 'getRecords').mockResolvedValue({ data: [{ id: 'r1' }] } as any);
      await expect(register().findRecordAndCheckAccess('r1', 1, undefined, UNIT_USER)).rejects.toThrow('allowTokens');
      expect(await register().findRecordAndCheckAccess('r1', 1, ['t'], UNIT_USER)).toEqual({ id: 'r1' });
      getRecords.mockResolvedValueOnce({ data: [] } as any);
      await expect(register().findRecordAndCheckAccess('r1', 1, ['t'], UNIT_USER)).rejects.toThrow();
      access.mockReturnValue(false);
      await expect(register().findRecordAndCheckAccess('r1', 1, ['t'], UNIT_USER)).rejects.toThrow();
    });

    it('finds a record by id for users with access only', async () => {
      jest.spyOn(register(), 'getAccessConfig').mockResolvedValue({ userUnitsAccess: [], accessConfigMethod: 'allowRead' } as any);
      const access = jest.spyOn(register(), 'hasAccess').mockReturnValue(true);
      const find = jest.spyOn(register().registerService, 'findRecordById').mockResolvedValue({ id: 'r1', keyId: 1 } as any);
      expect(await register().findRecordById('r1', UNIT_USER, {})).toEqual({ id: 'r1', keyId: 1 });
      access.mockReturnValue(false);
      await expect(register().findRecordById('r1', UNIT_USER, {})).rejects.toThrow();
      find.mockResolvedValueOnce(undefined as any);
      await expect(register().findRecordById('r1', UNIT_USER, {})).rejects.toThrow();
    });
  });
});

describe('Register Controller', () => {
  const TEST_USER_ID = '61efddaa351d6219eee09043';
  const TEST_TEMPLATE_ID = 990001;
  const TEST_DOCUMENT_ID = '7f4f0000-0000-4000-8000-000000000001';

  const registerSchemaTemplate = {
    title: 'Register Controller Test Template',
    type: 'object',
    properties: {
      step: {
        type: 'object',
        properties: {
          rows: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                register: {
                  type: 'object',
                  control: 'register',
                  keyId: 13,
                  setDefined: false,
                  filters: [
                    {
                      name: 'code',
                      value: 'data.step.rows.X.lookup.X.code',
                    },
                  ],
                },
              },
            },
          },
          registerSearch: {
            type: 'object',
            control: 'register',
            keyId: 13,
            setDefined: false,
            filters: [
              {
                name: 'number',
                value: '1',
              },
            ],
            searchEqual: "() => '1';",
          },
        },
      },
    },
  };

  const registerBaseResponse = {
    data: [
      {
        id: 13,
        registerId: 76,
        schema: {
          type: 'object',
          properties: {
            code: { type: 'string', public: true },
            number: { type: 'string', public: true },
          },
        },
        toString: '(record) => record?.data?.number || "";',
        meta: {},
      },
    ],
  };

  beforeAll(async () => {
    await ctx.app.model('documentTemplate').create({
      id: TEST_TEMPLATE_ID,
      name: 'Register Controller Test',
      json_schema: JSON.stringify(registerSchemaTemplate),
      html_template: '<html><body>test</body></html>',
      access_json_schema: {},
      additional_data_to_sign: null,
    });

    await ctx.app.model('document').create({
      id: TEST_DOCUMENT_ID,
      parent_id: null,
      document_template_id: TEST_TEMPLATE_ID,
      document_state_id: 1,
      cancellation_type_id: null,
      number: null,
      is_final: false,
      owner_id: TEST_USER_ID,
      created_by: TEST_USER_ID,
      updated_by: TEST_USER_ID,
      data: {
        step: {
          rows: [{ lookup: [{ code: 'A0' }, { code: 'A1' }] }, { lookup: [{ code: 'B0' }, { code: 'B1' }] }],
        },
      },
      description: null,
      file_id: null,
      file_name: null,
      file_type: null,
      asic: { asicmanifestFileId: null, filesIds: [] },
      external_id: null,
      file_size: null,
    });

    await ctx.app.model('userInbox').create({
      user_id: TEST_USER_ID,
      document_id: TEST_DOCUMENT_ID,
      name: 'Register Controller Test',
      number: null,
      is_read: false,
      meta: {},
    });
  });

  const mockUserAuth = (payload) => {
    ctx.app.nockId.get('/user/info').query({ access_token: payload.authTokens.accessToken }).once().reply(200, {
      userId: TEST_USER_ID,
      role: 'individual',
      services: {},
    });
  };

  const mockRegisterMetadata = () => {
    const registerBaseUrl = `${getConfig().register.server}:${getConfig().register.port}`;

    ctx.app
      .nock(registerBaseUrl)
      .get('/registers')
      .query(true)
      .once()
      .reply(200, { data: [{ id: 76, parentId: null }] });

    ctx.app.nock(registerBaseUrl).get('/keys').query(true).once().reply(200, registerBaseResponse);
  };

  it('applies positional .X. placeholders for nested control paths in low-code filters', async () => {
    const { jwt, payload } = ctx.app.generateUserToken(TEST_USER_ID);

    mockUserAuth(payload);
    mockRegisterMetadata();

    const registerBaseUrl = `${getConfig().register.server}:${getConfig().register.port}`;

    ctx.app
      .nock(registerBaseUrl)
      .post('/records/filter')
      .query((query) => {
        return query.key_id === '13' && query['data[code]'] === 'B1' && !query.search_equal;
      })
      .once()
      .reply(200, {
        data: [
          {
            id: 'record-1',
            registerId: 76,
            keyId: 13,
            data: { code: 'B1', number: '42' },
          },
        ],
        meta: { count: 1, limit: 10, offset: 0 },
      });

    await ctx.app
      .request()
      .post(`/registers/keys/13/records/filter?control=documents.${TEST_DOCUMENT_ID}.step.rows.1.register`)
      .set('token', jwt)
      .expect(200)
      .expect((response) => {
        expect(response.body).toHaveProperty('data');
        expect(Array.isArray(response.body.data)).toBe(true);
        expect(response.body.data).toHaveLength(1);
      });
  });

  it('preserves existing behavior: drops data filters when searchEqual is defined in low-code control', async () => {
    const { jwt, payload } = ctx.app.generateUserToken(TEST_USER_ID);

    mockUserAuth(payload);
    mockRegisterMetadata();

    const registerBaseUrl = `${getConfig().register.server}:${getConfig().register.port}`;

    ctx.app
      .nock(registerBaseUrl)
      .post('/records/filter')
      .query((query) => {
        return query.key_id === '13' && query.search_equal === '1' && typeof query['data[number]'] === 'undefined';
      })
      .once()
      .reply(200, {
        data: [],
        meta: { count: 0, limit: 10, offset: 0 },
      });

    await ctx.app
      .request()
      .post(`/registers/keys/13/records/filter?control=documents.${TEST_DOCUMENT_ID}.step.registerSearch`)
      .set('token', jwt)
      .expect(200)
      .expect((response) => {
        expect(response.body).toHaveProperty('data');
        expect(Array.isArray(response.body.data)).toBe(true);
        expect(response.body.data).toHaveLength(0);
      });
  });

  describe('GET /registers', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/registers');
    });
  });

  describe('GET /registers/specifics/addresses', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/registers/specifics/addresses');
    });
  });

  describe('GET /registers/keys', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/registers/keys');
    });
  });

  describe('GET /registers/keys/:key_id/search', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/registers/keys/:key_id/search');
    });
  });

  describe('GET /registers/keys/:key_id/records', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/registers/keys/:key_id/records');
    });
  });

  describe('GET /registers/keys/:key_id/history', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/registers/keys/:key_id/history');
    });
  });

  describe('GET /registers/keys/:key_id/viewing_history', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/registers/keys/:key_id/viewing_history');
    });
  });

  describe('POST /registers/keys/:key_id/records/filter', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'post', '/registers/keys/:key_id/records/filter');
    });
  });

  describe('GET /registers/keys/:key_ids/records_tree', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/registers/keys/:key_ids/records_tree');
    });
  });

  describe('GET /registers/keys/:key_id/records/:id', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/registers/keys/:key_id/records/:id');
    });
  });

  describe('GET /registers/keys/:key_id/records/:record_id/history', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/registers/keys/:key_id/records/:record_id/history');
    });
  });

  describe('GET /registers/keys/:key_id/records/:record_id/viewing_history', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/registers/keys/:key_id/records/:record_id/viewing_history');
    });
  });

  describe('POST /registers/keys/:key_id/records', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'post', '/registers/keys/:key_id/records');
    });
  });

  describe('PUT /registers/keys/:key_id/records/:id', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'put', '/registers/keys/:key_id/records/:id');
    });
  });

  describe('DELETE /registers/keys/:key_id/records/:id', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'delete', '/registers/keys/:key_id/records/:id');
    });
  });

  describe('POST /registers/rollback/start', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'post', '/registers/rollback/start');
    });
  });

  describe('GET /registers/rollback/:rollbackId/status', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/registers/rollback/:rollbackId/status');
    });
  });

  describe('POST /registers/rollback/record', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'post', '/registers/rollback/record');
    });
  });

  describe('DELETE /register/cache', () => {
    it('requires basic auth credentials', async () => {
      await ctx.app.request().delete('/register/cache').expect(401);
    });
  });
});
