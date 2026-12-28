import { getIdApiClient, IdApiError } from '@liquio/back-core';

import { TestApp } from './test-app';
import { expectAuthRequired } from './helpers/auth_guard';
import { HttpRequest } from '../src/lib/http_request';
import { DownloadToken } from '../src/lib/download_token';
import { getConfig, getBusinesses } from '../src/lib/context';
import { addUnit, userRequest, seedScenario, addTemplatePair, SCENARIO } from './helpers/scenario';

const ctx = TestApp.use({ fixtures: false });

beforeAll(async () => {
  await seedScenario(ctx.app);
});

describe('Auth Controller', () => {
  const TEST_USER_ID = '61efddaa351d6219eee09044';

  describe('POST /auth/login', () => {
    it('rejects a login attempt with an invalid auth code', async () => {
      // The LiquioId provider is asked to exchange this code for tokens,
      // which fails since there's no real LiquioId server to talk to.
      await ctx.app.request().post('/auth/login').send({ code: 'invalid-test-code' }).expect(401);
    });
  });

  describe('GET /auth/me', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/auth/me');
    });

    it('returns the authenticated user info', async () => {
      const { jwt, payload } = ctx.app.generateUserToken(TEST_USER_ID);

      ctx.app.nockId.get('/user/info').query({ access_token: payload.authTokens.accessToken }).once().reply(200, {
        userId: TEST_USER_ID,
        role: 'individual',
        services: {},
      });

      await ctx.app
        .request()
        .get('/auth/me')
        .set('token', jwt)
        .expect(200)
        .expect((response) => {
          expect(response.body).toHaveProperty('data');
        });
    });
  });

  describe('POST /auth/bearer', () => {
    it('rejects a request with no basic auth credentials', async () => {
      await ctx.app.request().post('/auth/bearer').expect(401);
    });

    it('rejects a Bearer token', async () => {
      await ctx.app.request().post('/auth/bearer').set('Authorization', 'Bearer abc').expect(401);
    });
  });
});

describe('Favorites Controller', () => {
  describe('GET /favorites/:entity_type', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/favorites/:entity_type');
    });
  });

  describe('GET /favorites/:entity_type/:entity_id', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/favorites/:entity_type/:entity_id');
    });
  });

  describe('POST /favorites/:entity_type/:entity_id', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'post', '/favorites/:entity_type/:entity_id');
    });
  });

  describe('DELETE /favorites/:entity_type/:entity_id', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'delete', '/favorites/:entity_type/:entity_id');
    });
  });
});

describe('Kyc Controller', () => {
  describe('POST /kyc/:provider', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'post', '/kyc/:provider');
    });
  });

  describe('PUT /kyc/:provider/:id', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'put', '/kyc/:provider/:id');
    });
  });

  describe('GET /kyc/:provider/:id', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/kyc/:provider/:id');
    });
  });
});

describe('Message Controller', () => {
  const TEST_USER_ID = '61efddaa351d6219eee0904f';

  const mockUserAuth = (payload) => {
    ctx.app.nockId
      .get('/user/info')
      .query({ access_token: payload.authTokens.accessToken })
      .once()
      .reply(200, { userId: TEST_USER_ID, role: 'individual', services: {} });
  };

  describe('GET /messages', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/messages');
    });

    it('returns a list of messages for an authenticated user', async () => {
      const { jwt, payload } = ctx.app.generateUserToken(TEST_USER_ID);
      mockUserAuth(payload);

      await ctx.app
        .request()
        .get('/messages')
        .set('token', jwt)
        .expect(200)
        .expect((response) => {
          expect(response.body).toHaveProperty('data');
        });
    });
  });

  describe('GET /messages attachments', () => {
    it('issues attachment download tokens bound to the requesting user', async () => {
      const { jwt, payload } = ctx.app.generateUserToken(TEST_USER_ID);
      mockUserAuth(payload);
      jest.spyOn(HttpRequest, 'send').mockResolvedValue({ result: [{ id: 1, meta: { attachments: [{ fileId: 'att-1' }] } }], meta: {} } as any);

      const response = await ctx.app.request().get('/messages').set('token', jwt).expect(200);

      const { downloadToken } = response.body.data[0].meta.attachments[0];
      expect(new DownloadToken().decrypt(downloadToken, TEST_USER_ID)).toBe('att-1');
      expect(() => new DownloadToken().decrypt(downloadToken, 'another-user')).toThrow();
    });
  });

  describe('PUT /messages/state', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'put', '/messages/state');
    });
  });

  describe('PUT /messages/:id/decrypt', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'put', '/messages/:id/decrypt');
    });
  });

  describe('GET /messages/count-unread', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/messages/count-unread');
    });
  });
});

describe('Redirect Controller', () => {
  describe('GET /redirect/auth', () => {
    it('redirects to the LiquioId auth endpoint', async () => {
      const response = await ctx.app.request().get('/redirect/auth');
      expect(response.status).toBe(302);
      expect(response.headers.location).toContain(getConfig().auth.LiquioId.routes.getCode);
    });

    it('passes PKCE parameters to the LiquioId auth endpoint', async () => {
      const challenge = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
      const response = await ctx.app.request().get(`/redirect/auth?state=s&code_challenge=${challenge}&code_challenge_method=S256`);
      expect(response.status).toBe(302);
      expect(response.headers.location).toContain(`code_challenge=${challenge}`);
      expect(response.headers.location).toContain('code_challenge_method=S256');
    });
  });

  describe('GET /redirect/logout', () => {
    it('redirects to the LiquioId logout endpoint', async () => {
      const response = await ctx.app.request().get('/redirect/logout');
      expect(response.status).toBe(302);
      expect(response.headers.location).toContain(getConfig().auth.LiquioId.routes.logout);
    });
  });
});

describe('User account', () => {
  const USER = 'account-user';

  const idApi = () => getIdApiClient() as any;
  const as = (extra: any = {}, userId = USER) => userRequest(ctx.app, userId, extra);

  beforeAll(async () => {
    await addUnit(ctx.app, {
      id: 990041,
      name: 'Account unit',
      heads: ['account-head'],
      members: ['account-member'],
      heads_ipn: [],
      members_ipn: [],
    });
  });

  afterEach(async () => {
    jest.restoreAllMocks();
  });

  describe('search', () => {
    it('collects users by ids, units, codes and free text without duplicates', async () => {
      jest.spyOn(idApi(), 'getUsersByIds').mockResolvedValue([{ userId: 'u1', name: 'One', email: 'one@example.test' }]);
      jest
        .spyOn(idApi(), 'getUserByCode')
        .mockResolvedValueOnce({ userId: 'u2', name: 'Two' })
        .mockResolvedValueOnce({ userId: 'u2', name: 'Two' })
        .mockResolvedValue(null);
      jest.spyOn(idApi(), 'searchUsers').mockResolvedValue([
        { userId: 'u1', name: 'One' },
        { userId: 'u3', name: 'Three' },
      ]);
      const response = await as({ role: 'admin' })('post', '/users/search').send({
        userIds: ['u1'],
        unitIds: [990041],
        ids: [990041],
        codes: ['111'],
        code: '222',
        search: 'Thr',
      });
      expect(response.status).toBe(200);
      expect(response.body.data.map((v) => v.userId).sort()).toEqual(['u1', 'u2', 'u3']);
    });
  });

  describe('profile', () => {
    it('updates the profile and clears the cached token', async () => {
      const update = jest.spyOn(idApi(), 'updateUser').mockResolvedValue(true);
      const response = await as({ phone: '+380501234501', email: 'a@example.test' })('put', '/users').send({
        gender: 'male',
        phone: '+380501234501',
        email: 'a@example.test',
        address: 'x',
      });
      expect(response.status).toBe(202);
      expect(update).toHaveBeenCalled();
    });

    it('rejects an unknown gender, unconfirmed phone or email and a legal entrepreneur switch', async () => {
      expect((await as()('put', '/users').send({ gender: 'robot' })).status).toBeGreaterThanOrEqual(400);
      expect((await as({ phone: '+380501234501' })('put', '/users').send({ phone: '+380501234502' })).status).toBeGreaterThanOrEqual(400);
      expect((await as({ email: 'a@example.test' })('put', '/users').send({ email: 'b@example.test' })).status).toBeGreaterThanOrEqual(400);
      expect((await as({ isLegal: true })('put', '/users').send({ isIndividualEntrepreneur: true })).status).toBeGreaterThanOrEqual(400);
    });

    it('allows unconfirmed values by config and reports ID API failures', async () => {
      const config = getConfig();
      config.user = { ...config.user, allowSetUnconfirmedPhone: true, allowSetUnconfirmedEmail: true };
      const update = jest.spyOn(idApi(), 'updateUser').mockResolvedValueOnce(false);
      expect((await as()('put', '/users').send({ phone: '+380501234501', email: 'c@example.test' })).status).toBeGreaterThanOrEqual(400);
      update.mockRejectedValueOnce(new Error('id down'));
      expect((await as()('put', '/users').send({ phone: '+380501234501' })).status).toBeGreaterThanOrEqual(400);
      config.user = { ...config.user, allowSetUnconfirmedPhone: false, allowSetUnconfirmedEmail: false };
    });
  });

  describe('two factor auth', () => {
    it('reads and sets the state', async () => {
      const read = await as({ useTwoFactorAuth: true, twoFactorType: 'phone' })('get', '/users/two_factor_auth');
      expect(read.body.data).toEqual({ useTwoFactorAuth: true, twoFactorType: 'phone' });
      const set = jest.spyOn(idApi(), 'setTwoFactorAuth').mockResolvedValue({ success: true });
      expect((await as()('post', '/users/two_factor_auth').send({ useTwoFactorAuth: true, twoFactorType: 'phone', code: '1' })).status).toBe(202);
      expect(set).toHaveBeenCalled();
      expect((await as()('post', '/users/two_factor_auth').send({ useTwoFactorAuth: true, twoFactorType: 'email' })).status).toBeGreaterThanOrEqual(
        400,
      );
      set.mockResolvedValueOnce({ success: false, error: 'wrong code' });
      expect((await as()('post', '/users/two_factor_auth').send({ useTwoFactorAuth: true })).status).toBeGreaterThanOrEqual(400);
      set.mockRejectedValueOnce(new Error('id down'));
      expect((await as()('post', '/users/two_factor_auth').send({ useTwoFactorAuth: true })).status).toBeGreaterThanOrEqual(400);
    });
  });

  describe('phone', () => {
    it('reports the phone verification status', async () => {
      expect((await as()('get', '/users/phone/exist')).status).toBeGreaterThanOrEqual(400);
      const ok = await as({ valid: { phone: true } })('get', '/users/phone/exist');
      expect(ok.body.data).toEqual({ exists: true });
    });

    it('checks if a phone is already used', async () => {
      const check = jest.spyOn(idApi(), 'checkPhoneExist').mockResolvedValue({ isExist: true, isConfirmed: false });
      const ok = await as()('get', '/users/phone/already_used').query({ phone: '+380501234501' });
      expect(ok.body.data).toEqual({ isExist: true, isConfirmed: false });
      check.mockRejectedValueOnce(new Error('id down'));
      expect((await as()('get', '/users/phone/already_used').query({ phone: '+380501234501' })).status).toBeGreaterThanOrEqual(400);
    });

    it('sends the sms for verification', async () => {
      const send = jest.spyOn(idApi(), 'sendSms').mockResolvedValue(undefined);
      expect((await as()('post', '/users/phone/send_sms_for_phone_verification').send({})).status).toBeGreaterThanOrEqual(400);
      expect((await as()('post', '/users/phone/send_sms_for_phone_verification').send({ phone: '+380501234501' })).status).toBe(202);
      send.mockRejectedValueOnce(new Error('sms down'));
      expect((await as()('post', '/users/phone/send_sms_for_phone_verification').send({ phone: '+380501234501' })).status).toBeGreaterThanOrEqual(
        400,
      );
    });

    it('verifies the phone and maps every ID API outcome', async () => {
      const verify = jest.spyOn(idApi(), 'verifyPhoneAndSet');
      const call = () => as()('post', '/users/phone/verify').send({ phone: '+380501234501', code: '123456' });
      expect((await as()('post', '/users/phone/verify').send({ code: '1' })).status).toBeGreaterThanOrEqual(400);
      verify.mockResolvedValueOnce({ data: { verified: true } });
      expect((await call()).body.data).toEqual({ verified: true });
      verify.mockRejectedValueOnce(new IdApiError('bad', { status: 400, body: { error: { message: 'Wrong code' } }, code: 'HTTP_ERROR' }));
      expect((await call()).body.error.message).toContain('Wrong code');
      verify.mockRejectedValueOnce(new Error('boom'));
      expect((await call()).status).toBeGreaterThanOrEqual(400);
      verify.mockResolvedValueOnce(undefined);
      expect((await call()).status).toBeGreaterThanOrEqual(400);
      verify.mockResolvedValueOnce({ error: { message: 'refused' } });
      expect((await call()).status).toBeGreaterThanOrEqual(400);
      verify.mockResolvedValueOnce({});
      expect((await call()).status).toBeGreaterThanOrEqual(400);
    });
  });

  describe('email', () => {
    it('changes, confirms, checks the code and checks the existence', async () => {
      const change = jest.spyOn(idApi(), 'changeEmail').mockResolvedValue(undefined);
      const confirm = jest.spyOn(idApi(), 'confirmChangeEmail').mockResolvedValue(undefined);
      const code = jest.spyOn(idApi(), 'checkEmailConfirmationCode').mockResolvedValue(undefined);
      const exists = jest.spyOn(idApi(), 'checkEmail').mockResolvedValue(true);
      expect((await as()('put', '/users/email/change').send({ email: 'd@example.test' })).status).toBe(202);
      expect((await as()('post', '/users/email/confirm').send({ email: 'd@example.test', code: '1' })).status).toBe(202);
      expect((await as()('post', '/users/email/check_email_confirmation_code').send({ email: 'd@example.test', code: '1' })).status).toBe(202);
      expect((await as()('post', '/users/email/check').send({ email: 'd@example.test' })).body.data).toEqual({ isExist: true });
      change.mockRejectedValueOnce(new Error('x'));
      confirm.mockRejectedValueOnce(new Error('x'));
      code.mockRejectedValueOnce(new Error('x'));
      exists.mockRejectedValueOnce(new Error('x'));
      expect((await as()('put', '/users/email/change').send({ email: 'd@example.test' })).status).toBeGreaterThanOrEqual(400);
      expect((await as()('post', '/users/email/confirm').send({ email: 'd@example.test', code: '1' })).status).toBeGreaterThanOrEqual(400);
      expect(
        (await as()('post', '/users/email/check_email_confirmation_code').send({ email: 'd@example.test', code: '1' })).status,
      ).toBeGreaterThanOrEqual(400);
      expect((await as()('post', '/users/email/check').send({ email: 'd@example.test' })).status).toBeGreaterThanOrEqual(400);
    });
  });
});

describe('User inbox', () => {
  const CREATOR = SCENARIO.userId;
  const OTHER = 'inbox-other-user';

  let nextId = 990470;
  const as = (userId = CREATOR) => userRequest(ctx.app, userId);
  const inboxBusiness = () => (getBusinesses() as any).userInbox;

  const finishedTask = async (inboxes: any, fileId: string | null = 'inbox-file') => {
    const id = nextId++;
    await addTemplatePair(ctx.app, id, {}, { required: [], fileName: '() => "Calculated name"' });
    await ctx.app.model('documentTemplate').update({ access_json_schema: { inboxes, workflowFiles: {} } }, { where: { id } });
    const created = await as()('post', '/tasks').send({ workflowTemplateId: SCENARIO.workflowTemplateId, taskTemplateId: id });
    expect(created.status).toBe(200);
    const task = created.body.data;
    await ctx.app
      .model('document')
      .update({ file_id: fileId, file_name: 'doc.pdf', file_type: 'application/pdf', number: 'N-1' }, { where: { id: task.documentId } });
    return { ...task, finished: true };
  };

  afterEach(async () => {
    jest.restoreAllMocks();
  });

  describe('sending to inboxes', () => {
    it('creates inbox records for the workflow creator and the calculated users', async () => {
      const task = await finishedTask({ workflowCreator: true, users: `() => ["${OTHER}", "${OTHER}"]` });
      await inboxBusiness().sendToInboxesIfNeedIt(task);
      await ctx.app.waitFor(async () => (await ctx.app.model('userInbox').count({ where: { document_id: task.documentId } })) === 2);
      const rows = await ctx.app.model('userInbox').findAll({ where: { document_id: task.documentId } });
      expect(rows.map((v) => v.user_id).sort()).toEqual([CREATOR, OTHER].sort());
      expect(rows[0].name).toBe('Calculated name');
    });

    it('accepts a single user string, ignores broken functions and skips unsuitable tasks', async () => {
      const single = await finishedTask({ users: `() => "${OTHER}"` });
      await inboxBusiness().sendToInboxesIfNeedIt(single);
      await ctx.app.waitFor(async () => (await ctx.app.model('userInbox').count({ where: { document_id: single.documentId } })) === 1);
      const broken = await finishedTask({ users: '() => { throw new Error("x"); }' });
      await inboxBusiness().sendToInboxesIfNeedIt(broken);
      const noFile = await finishedTask({ workflowCreator: true }, null);
      await inboxBusiness().sendToInboxesIfNeedIt(noFile);
      await inboxBusiness().sendToInboxesIfNeedIt({ ...single, finished: false });
      await inboxBusiness().sendToInboxesIfNeedIt({ ...single, documentId: undefined });
      await inboxBusiness().sendToInboxesIfNeedIt({ ...single, documentId: '00000000-0000-4000-8000-000000000000' });
      await inboxBusiness().sendToInboxesIfNeedIt(undefined);
      expect(await ctx.app.model('userInbox').count({ where: { document_id: [broken.documentId, noFile.documentId] } })).toBe(0);
    });
  });

  describe('HTTP', () => {
    it('lists inboxes with calculated file info and caches it in the meta', async () => {
      const task = await finishedTask({ workflowCreator: true });
      await inboxBusiness().sendToInboxesIfNeedIt(task);
      await ctx.app.waitFor(async () => (await ctx.app.model('userInbox').count({ where: { document_id: task.documentId } })) === 1);
      await ctx.app.model('documentAttachment').create({
        document_id: task.documentId,
        link: 'generated-link',
        name: 'g.pdf',
        type: 'application/pdf',
        size: 1,
        labels: [],
        is_generated: true,
        is_system: false,
        meta: {},
      });
      await ctx.app.model('documentSignature').create({
        document_id: task.documentId,
        signature: JSON.stringify(['sig']),
        certificate: 'fake-certificate',
        created_by: CREATOR,
        created_at: new Date(),
        updated_at: new Date(),
      });
      const storage = (getBusinesses() as any).document.files.host.storageService.provider;
      jest.spyOn(storage, 'getP7sMetadata').mockResolvedValue([{ file_id: 'inbox-file' }] as any);
      jest.spyOn((getBusinesses() as any).task.eds, 'getSignatureInfo').mockResolvedValue({ signer: 'S' } as any);
      const first = await as()('get', '/user-inboxes').query({ page: 1, count: 10 });
      expect(first.status).toBe(200);
      expect(first.body.data[0]).toMatchObject({ fileType: 'application/pdf', hasP7sSignature: true });
      expect(first.body.data[0].generatedAttachments[0].downloadToken).toBeTruthy();
      const inboxToken = first.body.data[0].downloadToken;
      expect(new DownloadToken().decrypt(inboxToken, CREATOR)).toBeTruthy();
      expect(() => new DownloadToken().decrypt(inboxToken, OTHER)).toThrow();
      await ctx.app.waitFor(
        async () => (await ctx.app.model('userInbox').findOne({ where: { document_id: task.documentId } })).meta.fileId === 'inbox-file',
      );
      const second = await as()('get', '/user-inboxes').query({ page: 1, count: 10 });
      expect(second.status).toBe(200);
      expect(second.body.data[0].fileType).toBe('application/pdf');
    });

    const sentInbox = async (fileId: string) => {
      const task = await finishedTask({ workflowCreator: true }, fileId);
      await inboxBusiness().sendToInboxesIfNeedIt(task);
      await ctx.app.waitFor(async () => (await ctx.app.model('userInbox').count({ where: { document_id: task.documentId } })) === 1);
      return task;
    };

    const storedMeta = async (documentId: string) => (await ctx.app.model('userInbox').findOne({ where: { document_id: documentId } })).meta;

    it('matches P7S info to an uncached inbox that follows a cached one', async () => {
      // The list is newest first, so the cached inbox is created last.
      const uncached = await sentInbox('uncached-file');
      const cached = await sentInbox('cached-file');
      const meta = { fileId: 'cached-file', fileType: 'application/pdf', hasP7sSignature: false, generatedAttachments: [] };
      await ctx.app.model('userInbox').update({ meta }, { where: { document_id: cached.documentId } });
      const storage = (getBusinesses() as any).document.files.host.storageService.provider;
      jest
        .spyOn(storage, 'getP7sMetadata')
        .mockImplementation(async (fileIds: string[]) => fileIds.filter((id) => id === 'uncached-file').map((id) => ({ file_id: id })));

      const response = await as()('get', '/user-inboxes').query({ page: 1, count: 2 });

      expect(response.status).toBe(200);
      expect(response.body.data.map((v) => [v.documentId, v.hasP7sSignature])).toEqual([
        [cached.documentId, false],
        [uncached.documentId, true],
      ]);
      await ctx.app.waitFor(async () => (await storedMeta(uncached.documentId)).hasP7sSignature === true);
    });

    it('lists an inbox whose document has no file without file info', async () => {
      const task = await sentInbox('removed-file');
      await ctx.app.model('document').update({ file_id: null }, { where: { id: task.documentId } });

      const response = await as()('get', '/user-inboxes').query({ page: 1, count: 1 });

      expect(response.status).toBe(200);
      expect(response.body.data[0]).toMatchObject({ documentId: task.documentId, hasP7sSignature: false, generatedAttachments: [] });
      expect(response.body.data[0]).not.toHaveProperty('downloadToken');
      expect(await storedMeta(task.documentId)).toEqual({});
    });

    it('counts unread inboxes and marks them as read for the owner only', async () => {
      const task = await finishedTask({ workflowCreator: true });
      await inboxBusiness().sendToInboxesIfNeedIt(task);
      await ctx.app.waitFor(async () => (await ctx.app.model('userInbox').count({ where: { document_id: task.documentId } })) === 1);
      const row = await ctx.app.model('userInbox').findOne({ where: { document_id: task.documentId } });
      const unread = await as()('get', '/user-inboxes/unread/count');
      expect(unread.status).toBe(200);
      expect((await as(OTHER)('put', `/user-inboxes/${row.id}/is-read`)).status).toBe(403);
      expect((await as()('put', '/user-inboxes/00000000-0000-4000-8000-000000000000/is-read')).status).toBe(404);
      expect((await as()('put', `/user-inboxes/${row.id}/is-read`)).status).toBe(200);
      expect((await ctx.app.model('userInbox').findByPk(row.id)).is_read).toBe(true);
    });
  });
});

describe('User Controller', () => {
  describe('POST /users/search', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'post', '/users/search');
    });
  });

  describe('GET /users/two_factor_auth', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/users/two_factor_auth');
    });
  });

  describe('POST /users/two_factor_auth', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'post', '/users/two_factor_auth');
    });
  });

  describe('PUT /users', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'put', '/users');
    });
  });

  describe('GET /users/phone/exist', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/users/phone/exist');
    });
  });

  describe('GET /users/phone/already_used', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/users/phone/already_used');
    });
  });

  describe('POST /users/phone/send_sms_for_phone_verification', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'post', '/users/phone/send_sms_for_phone_verification');
    });
  });

  describe('POST /users/phone/verify', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'post', '/users/phone/verify');
    });
  });

  describe('PUT /users/email/change', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'put', '/users/email/change');
    });
  });

  describe('POST /users/email/confirm', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'post', '/users/email/confirm');
    });
  });

  describe('POST /users/email/check_email_confirmation_code', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'post', '/users/email/check_email_confirmation_code');
    });
  });

  describe('POST /users/email/check', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'post', '/users/email/check');
    });
  });
});

describe('UserInbox Controller', () => {
  const TEST_USER_ID = '61efddaa351d6219eee09050';

  const mockUserAuth = (payload) => {
    ctx.app.nockId
      .get('/user/info')
      .query({ access_token: payload.authTokens.accessToken })
      .once()
      .reply(200, { userId: TEST_USER_ID, role: 'individual', services: {} });
  };

  describe('GET /user-inboxes', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/user-inboxes');
    });

    it('returns a list of user inboxes for an authenticated user', async () => {
      const { jwt, payload } = ctx.app.generateUserToken(TEST_USER_ID);
      mockUserAuth(payload);

      await ctx.app
        .request()
        .get('/user-inboxes')
        .set('token', jwt)
        .expect(200)
        .expect((response) => {
          expect(response.body).toHaveProperty('data');
        });
    });
  });

  describe('GET /user-inboxes/unread/count', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/user-inboxes/unread/count');
    });
  });

  describe('PUT /user-inboxes/:id/is-read', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'put', '/user-inboxes/:id/is-read');
    });
  });
});
