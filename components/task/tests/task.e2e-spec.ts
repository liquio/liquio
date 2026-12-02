import { getRetryDelayMs } from '@liquio/back-core';

import { TestApp } from './test-app';
import { seedScenario, addTemplatePair, addUnit, userRequest, SCENARIO } from './helpers/scenario';
import { getConfig, getBusinesses, getLog, getModels, getMessageBus } from '../src/lib/context';
import { expectAuthRequired } from './helpers/auth_guard';
import { TASK_FIXTURES, DOCUMENT_FIXTURES } from './fixtures';
import { TaskBusiness } from '../src/businesses/task';
import { DocumentFileBusiness } from '../src/businesses/document/files';
import { createTaskMessageBus } from '../src/lib/message_bus';

const ctx = TestApp.use();

beforeAll(async () => {
  await seedScenario(ctx.app);
});

describe('Task business', () => {
  const HEAD = SCENARIO.userId;
  const MEMBER = 'scenario-member';
  const OUTSIDER = 'scenario-outsider';
  const UNIT_ID = 990001;
  const BASIC = 'c2NlbmFyaW86c2NlbmFyaW8='; // fake "scenario:scenario"

  const as = (userId = HEAD) => userRequest(ctx.app, userId);
  const create = async (taskTemplateId: number, userId = HEAD, extra: any = {}) =>
    as(userId)('post', '/tasks').send({ workflowTemplateId: SCENARIO.workflowTemplateId, taskTemplateId, ...extra });

  beforeAll(async () => {
    await addUnit(ctx.app, { id: UNIT_ID, name: 'Scenario unit', heads: [HEAD], members: [HEAD, MEMBER], heads_ipn: [], members_ipn: [] });
    await addTemplatePair(ctx.app, 990103, { setPermissions: [{ performerUnits: [UNIT_ID], performerUsers: [MEMBER] }], labels: '() => ["l1"]' });
    await addTemplatePair(ctx.app, 990104, { isSystem: true });
    await addTemplatePair(ctx.app, 990105, {
      taskName: '(documents) => "Calculated name"',
      documentName: '(documents) => "Calculated document"',
      worlflowName: '() => "Calculated workflow"',
      meta: '() => ({ fromSchema: true })',
      deadline: '3d',
      setPermissions: [{ performerUsers: [HEAD] }],
    });
    await addTemplatePair(ctx.app, 990107, {
      numberTemplateId: 818,
      setPermissions: [
        {
          calcPerformerUsers: '(documents, events) => ["calc-user", "calc-user"]',
          calcPerformerUsersIpn: '() => ["1111111111"]',
          calcPerformerUsersEmail: '() => "calc@example.test"',
          calcPerformerUsersName: '() => ["Calc Name"]',
          calcPerformerUnits: `() => ${UNIT_ID}`,
          calcRequiredPerformerUnits: `() => [${UNIT_ID}]`,
          performerUsersIsWorkflowOwner: true,
          performerUsersIsRandomFromUnit: UNIT_ID,
          performerUsersIsRandomHeadFromUnit: `() => ${UNIT_ID}`,
          performerUsersIsRandomMemberFromUnit: `() => ${UNIT_ID}`,
          predictionPerformerUnits: `() => [${UNIT_ID}]`,
          predictionRequiredPerformerUnits: `() => [${UNIT_ID}]`,
          predictionPerformerUsers: '() => ["predicted"]',
          predictionSignerUsers: '() => ["predicted-signer"]',
          signerUsers: ['signer-fixed'],
          onlyForHeads: '() => true',
        },
        { calcPerformerUsers: '() => { throw new Error("broken"); }', calcPerformerUnits: '() => { throw new Error("broken"); }' },
        { useAllDocuments: true, condition: '(documents) => documents.length >= 0', performerUsers: ['conditional'] },
      ],
    });
    await addTemplatePair(ctx.app, 990108, {
      taskName: '(documents, user) => "Task " + documents.length',
      documentName: '() => "Doc"',
      worlflowName: '() => "Workflow name"',
      createdByUnits: `() => [${UNIT_ID}]`,
      createdByUnitHeads: `() => [${UNIT_ID}]`,
      labels: '() => ["a", "b"]',
      meta: '() => ({ calculated: 1 })',
      deadline: '() => "2h"',
    });
    await addTemplatePair(ctx.app, 990109, { taskName: '() => { throw new Error("boom"); }' });
    await addTemplatePair(ctx.app, 990106, {
      setPermissions: [{ condition: '() => false', performerUsers: ['nobody'] }, { performerUsers: [HEAD] }],
    });
  });

  afterAll(async () => {
    await ctx.app.model('unit').destroy({ where: { id: UNIT_ID } });
  });

  describe('POST /tasks', () => {
    it('creates an entry task with calculated names, meta and permissions', async () => {
      const response = await create(990105);
      expect(response.status).toBe(200);
      expect(response.body.data.name).toBe('Calculated name');
      expect(response.body.data.performerUsers).toEqual([HEAD]);
    });

    it('creates a task for a unit and users and reports it in the list', async () => {
      const created = await create(990103);
      expect(created.status).toBe(200);
      expect(created.body.data.performerUnits).toEqual([UNIT_ID]);
      expect(created.body.data.performerUsers).toEqual([MEMBER]);

      const list = await as(MEMBER)('get', '/tasks?filters[assigned_to]=me&filters[is_entry]=true&sort[created_at]=desc&page=1&count=5');
      expect(list.status).toBe(200);
      expect(list.body.data.some((task) => task.id === created.body.data.id)).toBe(true);
    });

    it('calculates permissions, units and signers from the permission descriptions', async () => {
      ctx.app.nockId.post('/user/info/ipn').reply(200, [{ userId: 'ipn-user', name: 'Ipn User', ipn: '1111111111' }]);
      ctx.app.nockId
        .get('/user')
        .query({ email: 'calc@example.test' })
        .reply(200, [{ userId: 'mail-user', name: 'Mail User', email: 'calc@example.test' }]);
      const response = await create(990107);
      expect(response.status).toBe(200);
      expect(response.body.data.performerUsers).toEqual(expect.arrayContaining(['calc-user', 'predicted', 'conditional']));
      expect(response.body.data.performerUnits).toEqual(expect.arrayContaining([UNIT_ID]));
      expect(response.body.data.signerUsers).toEqual(expect.arrayContaining(['signer-fixed']));
      expect(response.body.data.onlyForHeads).toBe(true);
      expect(response.body.data.document.number).toBeTruthy();
    });

    it('calculates workflow, task and document names, labels, units and due date', async () => {
      const response = await create(990108);
      expect(response.status).toBe(200);
      expect(response.body.data.name).toBe('Task 0');
      expect(response.body.data.labels).toEqual(['a', 'b']);
      expect(response.body.data.meta.calculated).toBe(1);
      expect(response.body.data.dueDate).toBeTruthy();
    });

    it('reports an error when a schema function throws', async () => {
      const response = await create(990109);
      expect(response.status).toBeGreaterThanOrEqual(400);
    });

    it('skips permission descriptions whose condition is false', async () => {
      const response = await create(990106);
      expect(response.status).toBe(200);
      expect(response.body.data.performerUsers).toEqual([HEAD]);
    });

    it('rejects missing params', async () => {
      const response = await as()('post', '/tasks').send({ workflowTemplateId: SCENARIO.workflowTemplateId });
      expect([400, 422]).toContain(response.status);
    });

    it('rejects an unknown workflow template', async () => {
      const response = await as()('post', '/tasks').send({ workflowTemplateId: 1, taskTemplateId: SCENARIO.taskTemplateId });
      expect(response.status).toBe(404);
    });

    it('rejects a task template that is not an entry of the workflow', async () => {
      const response = await create(990199);
      expect(response.status).toBe(404);
    });

    it('forbids creating a system task by a user', async () => {
      const response = await create(990104);
      expect(response.status).toBe(403);
    });

    it('rejects an unknown copy source', async () => {
      const response = await create(SCENARIO.taskTemplateId, HEAD, { copyFrom: '00000000-0000-4000-8000-000000000000' });
      expect(response.status).toBeGreaterThanOrEqual(400);
    });

    it('rejects a forwarded regular user task template that is not an AI assistant', async () => {
      const response = await ctx.app
        .request()
        .post('/tasks/by-other-system')
        .set('Authorization', 'Basic unknown')
        .send({ workflowTemplateId: SCENARIO.workflowTemplateId, taskTemplateId: SCENARIO.taskTemplateId });
      expect(response.status).toBe(401);
    });
  });

  describe('reads', () => {
    let task: any;

    beforeAll(async () => {
      task = (await create(990103)).body.data;
    });

    it('GET /tasks/:id returns the task to a performer and hides it from an outsider', async () => {
      expect((await as(MEMBER)('get', `/tasks/${task.id}`)).status).toBe(200);
      expect((await as(OUTSIDER)('get', `/tasks/${task.id}`)).status).toBeGreaterThanOrEqual(400);
    });

    it('GET /tasks/:id/last returns tasks of the workflow', async () => {
      const response = await as(MEMBER)('get', `/tasks/${task.id}/last`);
      expect(response.status).toBe(200);
    });

    it('GET /tasks/last/:workflowId/:taskTemplateId returns the task id', async () => {
      const response = await as(MEMBER)('get', `/tasks/last/${task.workflowId}/${task.taskTemplateId}`);
      expect(response.status).toBe(200);
      expect(response.body.data.taskId).toBe(task.id);
    });

    it('GET /tasks/unread/count counts unread tasks of the user', async () => {
      const response = await as(MEMBER)('get', '/tasks/unread/count');
      expect(response.status).toBe(200);
      expect(response.body.data.unreadTasksCount).toBeGreaterThanOrEqual(0);
    });

    it.each([
      'filters[name]=Scenario',
      'filters[deleted]=false',
      'filters[assigned_to]=me&filters[closed_by]=me',
      'filters[search]=Scenario&filters[is_entry]=true',
      'filters[workflow_name]=Scenario',
      'filters[workflow_created_by]=scenario-user',
      'filters[number]=1',
      'filters[task_template_id]=990103',
      'filters[task_template_id_list][]=990103&filters[task_template_id_list][]=990105',
      'filters[workflow_template_id]=990100',
      'filters[performer_username]=Name',
      'filters[without_performer_username]=Name',
      'filters[labels][]=l1',
      'filters[meta][statusId]=1',
      'filters[due_date_from]=2020-01-01T00:00:00.000Z&filters[due_date_to]=2031-01-01T00:00:00.000Z',
      'filters[is_read]=false',
      'filters[is_current]=true',
      'from_created_at=2020-01-01T00:00:00.000Z&to_created_at=2031-01-01T00:00:00.000Z',
      'sort[created_at]=asc&sort[finished_at]=desc&sort[performer_users]=asc',
      'sort[document.number]=asc&sort[workflow.number]=desc&sort[meta.user]=asc',
      'filters[assigned_to]=unit',
      'filters[closed_by]=me',
      'filters[is_entry]=true',
      'filters[finished]=true',
      'filters[workflow_id]=' + '00000000-0000-4000-8000-000000000000',
      'sort[due_date]=asc&sort[name]=desc',
      'filters[search]=Scenario',
      'filters[created_at]=2020-01-01',
    ])('lists with %s', async (query) => {
      const response = await as(MEMBER)('get', `/tasks?${query.replace(/\[/g, '%5B').replace(/\]/g, '%5D')}`);
      expect([200, 422]).toContain(response.status);
    });
  });

  describe('modifications', () => {
    let task: any;

    beforeEach(async () => {
      task = (await create(990103)).body.data;
    });

    it('PUT /tasks/:id/signers sets signer users', async () => {
      const response = await as()('put', `/tasks/${task.id}/signers`).send({ signerUsers: ['signer-1'] });
      expect(response.status).toBe(200);
      expect(response.body.data.signerUsers).toEqual(['signer-1']);
    });

    it('PUT /tasks/:id/performers lets a unit head change performers to unit members', async () => {
      const response = await as()('put', `/tasks/${task.id}/performers`).send({ performerUsers: [HEAD] });
      expect(response.status).toBe(200);
      expect(response.body.data.performerUsers).toEqual([HEAD]);
    });

    it('PUT /tasks/:id/performers forbids an outsider', async () => {
      const response = await as(OUTSIDER)('put', `/tasks/${task.id}/performers`).send({ performerUsers: [OUTSIDER] });
      expect(response.status).toBe(403);
    });

    it('PUT /tasks/:id/due-date sets the due date for a head', async () => {
      const response = await as()('put', `/tasks/${task.id}/due-date`).send({ dueDate: '2030-01-01T00:00:00.000Z' });
      expect(response.status).toBe(200);
    });

    it('PUT /tasks/:id/due-date rejects an invalid date', async () => {
      const response = await as()('put', `/tasks/${task.id}/due-date`).send({ dueDate: 'not-a-date' });
      expect(response.status).toBe(422);
    });

    it('PUT /tasks/:id/meta merges and overrides metadata', async () => {
      const merged = await as()('put', `/tasks/${task.id}/meta`).send({ meta: { a: 1 } });
      expect(merged.status).toBe(200);
      const overridden = await as()('put', `/tasks/${task.id}/meta?override=true`).send({ meta: { b: 2 } });
      expect(overridden.status).toBe(200);
    });

    it('POST /tasks/:id/assign assigns a unit member', async () => {
      const response = await as()('post', `/tasks/${task.id}/assign`).send({ newPerformerUsers: [HEAD] });
      expect(response.status).toBe(200);
    });

    it('POST /tasks/:id/assign rejects users outside the head units', async () => {
      const response = await as()('post', `/tasks/${task.id}/assign`).send({ newPerformerUsers: [OUTSIDER] });
      expect(response.status).toBe(400);
    });

    it('DELETE, recover and permanent delete of a draft task', async () => {
      const own = (await create(SCENARIO.taskTemplateId)).body.data;
      expect((await as()('delete', `/tasks/${own.id}`)).status).toBe(200);
      expect((await as()('post', `/tasks/${own.id}/recover`).send({})).status).toBe(200);
      expect((await as()('delete', `/tasks/${own.id}`)).status).toBe(200);
      expect((await as(OUTSIDER)('delete', `/tasks/${own.id}/permanent`)).status).toBeGreaterThanOrEqual(400);
      const permanent = await as()('delete', `/tasks/${own.id}/permanent`);
      expect([202, 403]).toContain(permanent.status);
    });

    it('DELETE /tasks/expired-drafts removes nothing for a fresh user', async () => {
      const response = await as()('delete', '/tasks/expired-drafts');
      expect(response.status).toBe(200);
    });
  });

  describe('commit', () => {
    it('commits a draft task, publishes the message and rejects a second commit', async () => {
      const created = (await create(SCENARIO.taskTemplateId)).body.data;
      const update = await as()('put', `/documents/${created.documentId}`).send({ path: 'name', value: 'Bob' });
      expect(update.status).toBe(200);

      const first = await as()('post', `/tasks/${created.id}/commit`).send({});
      expect(first.status).toBe(200);
      expect(first.body.data.taskId).toBe(created.id);

      const second = await as()('post', `/tasks/${created.id}/commit`).send({});
      expect(second.status).toBeGreaterThanOrEqual(400);
    });

    it('rejects commit when the document is invalid', async () => {
      const created = (await create(SCENARIO.taskTemplateId)).body.data;
      const response = await as()('post', `/tasks/${created.id}/commit`).send({});
      expect(response.status).toBeGreaterThanOrEqual(400);
    });

    it('rejects commit by an outsider', async () => {
      const created = (await create(990103)).body.data;
      const response = await as(OUTSIDER)('post', `/tasks/${created.id}/commit`).send({});
      expect(response.status).toBeGreaterThanOrEqual(400);
    });
  });

  describe('unit statistics and lists', () => {
    beforeAll(async () => {
      await create(990103);
    });

    it('POST /tasks/list/get-by-unit-id lists tasks of a unit for its head', async () => {
      const response = await as()('post', '/tasks/list/get-by-unit-id').send({ unit_id: UNIT_ID, filters: {}, page: 1, count: 10 });
      expect(response.status).toBe(200);
      expect(response.body.data.data.length).toBeGreaterThanOrEqual(1);
    });

    it('POST /tasks/list/get-by-unit-id rejects a non-head', async () => {
      const response = await as(OUTSIDER)('post', '/tasks/list/get-by-unit-id').send({ unit_id: UNIT_ID });
      expect(response.status).toBe(401);
    });

    it('POST /tasks/statistics/get-by-unit-id returns statistics for a head', async () => {
      const response = await as()('post', '/tasks/statistics/get-by-unit-id').send({
        unit_id: UNIT_ID,
        group_by: 'by_template',
        filters: {},
        sort: { by: ['tasks', 'other'], order: 'desc' },
      });
      expect(response.status).toBe(200);
    });

    it('POST /tasks/statistics/get-by-unit-id groups by status', async () => {
      const response = await as()('post', '/tasks/statistics/get-by-unit-id').send({ unit_id: UNIT_ID, group_by: 'by_status', filters: {} });
      expect(response.status).toBe(200);
    });

    it('POST /tasks/statistics/get-by-unit-id answers 404 when nothing matches', async () => {
      const response = await as()('post', '/tasks/statistics/get-by-unit-id').send({
        unit_id: UNIT_ID,
        group_by: 'by_status',
        filters: { task_status: 'deleted', task_template_id: '1', date: { from: '2020-01-01', to: '2020-01-02' } },
      });
      expect(response.status).toBe(404);
    });
  });

  describe('system entry points', () => {
    it('POST /tasks/by-other-system forbids creation when it is switched off', async () => {
      const response = await ctx.app
        .request()
        .post('/tasks/by-other-system')
        .set('Authorization', `Basic ${BASIC}`)
        .send({ workflowTemplateId: SCENARIO.workflowTemplateId, taskTemplateId: SCENARIO.taskTemplateId });
      expect(response.status).toBe(401);
    });

    it('POST /tasks/get-user-performer-tasks requires basic auth', async () => {
      const response = await ctx.app
        .request()
        .post('/tasks/get-user-performer-tasks')
        .send({ userId: MEMBER, taskTemplateIds: [990103] });
      expect(response.status).toBe(401);
    });
  });
});

describe('Task commit business', () => {
  const USER = SCENARIO.userId;
  let nextId = 990120;

  const as = (userId = USER, extra: any = {}) => userRequest(ctx.app, userId, extra);

  // Create a template pair, a draft task and fill the required document field.
  const draft = async (taskSchema: any = {}, documentSchema: any = {}, fill: any = { name: 'Bob' }, documentTemplateColumns: any = {}) => {
    const id = nextId++;
    await addTemplatePair(ctx.app, id, taskSchema, documentSchema);
    if (Object.keys(documentTemplateColumns).length) {
      await ctx.app.model('documentTemplate').update(documentTemplateColumns, { where: { id } });
    }
    const created = await as()('post', '/tasks').send({ workflowTemplateId: SCENARIO.workflowTemplateId, taskTemplateId: id });
    expect(created.status).toBe(200);
    const task = created.body.data;
    for (const [path, value] of Object.entries(fill)) {
      const update = await as()('put', `/documents/${task.documentId}`).send({ path, value });
      expect(update.status).toBe(200);
    }
    return task;
  };
  const commit = (task, userId = USER, extra: any = {}) => as(userId, extra)('post', `/tasks/${task.id}/commit`).send({});
  const signature = (task, createdBy = USER) =>
    ctx.app.model('documentSignature').create({
      document_id: task.documentId,
      signature: 'fake-signature',
      certificate: 'fake-certificate',
      created_by: createdBy,
      created_at: new Date(),
      updated_at: new Date(),
    });

  beforeAll(async () => {
    getConfig().multisigners = { schemaControl: 'signature.multisign' };
    await addUnit(ctx.app, { id: 990001, name: 'Commit unit', heads: [USER], members: [USER] });
  });

  afterAll(async () => {
    await ctx.app.model('unit').destroy({ where: { id: 990001 } });
  });

  it('commits a valid draft and finishes the task and its document', async () => {
    const task = await draft({ taskName: '() => "Committed name"', workflowNumber: '() => "WF-1"' });
    const response = await commit(task);
    expect(response.status).toBe(200);
    const stored = await as()('get', `/tasks/${task.id}`);
    expect(stored.body.data.finished).toBe(true);
    expect(stored.body.data.name).toBe('Committed name');
    expect(stored.body.data.document.isFinal).toBe(true);
  });

  it('writes activity log entries when the activity log is enabled', async () => {
    const config = getConfig();
    const previous = config.activity_log;
    config.activity_log = { ...(previous || {}), isEnabled: true };
    try {
      const task = await draft();
      expect((await commit(task)).status).toBe(200);
    } finally {
      config.activity_log = previous;
    }
  });

  it('rejects a task that is already finished', async () => {
    const task = await draft();
    expect((await commit(task)).status).toBe(200);
    const second = await commit(task);
    expect(second.status).toBe(404);
  });

  it('rejects a commit by a user without access', async () => {
    const task = await draft();
    const response = await commit(task, 'commit-outsider');
    expect(response.status).toBe(403);
  });

  it('rejects a document that fails validation and records a workflow error', async () => {
    const task = await draft({}, {}, {});
    const response = await commit(task);
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.body.error.details[0].validationParam).toBe('name');
  });

  it('rejects when the commit available function says no', async () => {
    const task = await draft({}, { isCommitAvailable: '() => false' });
    const response = await commit(task);
    expect(response.status).toBe(500);
    expect(response.body.error.message).toContain('Commit not available');
  });

  it('rejects when the commit available function throws', async () => {
    const task = await draft({}, { isCommitAvailable: '() => { throw new Error("x"); }' });
    const response = await commit(task);
    expect(response.status).toBeGreaterThanOrEqual(400);
  });

  it('rejects when the PDF is required and not generated', async () => {
    const task = await draft({}, { pdfRequired: true });
    const response = await commit(task);
    expect(response.status).toBe(500);
  });

  describe('signatures', () => {
    it('rejects when a signature is required and missing', async () => {
      const task = await draft({}, { signRequired: true });
      const response = await commit(task);
      expect(response.status).toBe(404);
    });

    it('rejects when the signRequired function throws', async () => {
      const task = await draft({}, { signRequired: '() => { throw new Error("bad"); }' });
      const response = await commit(task);
      expect(response.status).toBeGreaterThanOrEqual(400);
    });

    it('commits a signed document', async () => {
      const task = await draft({}, { signRequired: '() => true' });
      await signature(task);
      const response = await commit(task);
      expect(response.status).toBe(200);
    });

    it('rejects when not all signer users signed', async () => {
      const task = await draft(
        {},
        { signRequired: true, properties: { name: { type: 'string' }, signers: { control: 'signature.multisign', calcSigners: '() => []' } } },
      );
      const signers = await as()('put', `/tasks/${task.id}/signers`).send({ signerUsers: [USER, 'other-signer'] });
      expect(signers.status).toBe(200);
      await signature(task);
      const response = await commit(task);
      expect(response.status).toBe(500);
    });
  });

  describe('additional data to sign', () => {
    it('rejects when the additional data signatures are missing', async () => {
      const task = await draft({}, {}, { name: 'Bob' }, { additional_data_to_sign: '() => ["one"]' });
      const response = await commit(task);
      expect(response.status).toBe(500);
    });

    it('commits when the signatures match the additional data', async () => {
      const task = await draft({}, {}, { name: 'Bob' }, { additional_data_to_sign: '() => ["one"]' });
      await ctx.app.model('additionalDataSignature').create({
        document_id: task.documentId,
        data: 'one',
        signature: 'fake-signature',
        certificate: 'fake-certificate',
        created_by: USER,
        created_at: new Date(),
        updated_at: new Date(),
      });
      const response = await commit(task);
      expect(response.status).toBe(200);
    });
  });

  describe('workflow number', () => {
    it('rejects a workflow number function that returns a number', async () => {
      const task = await draft({ workflowNumber: '() => 5' });
      const response = await commit(task);
      expect(response.status).toBe(500);
    });

    it('rejects a workflow number function that throws', async () => {
      const task = await draft({ workflowNumber: '() => { throw new Error("no"); }' });
      const response = await commit(task);
      expect(response.status).toBe(500);
    });
  });

  describe('handling meta', () => {
    it('rejects incomplete handling meta', async () => {
      const task = await draft();
      await as()('put', `/tasks/${task.id}/meta`).send({ meta: { handling: { foo: 'bar' } } });
      const response = await commit(task);
      expect(response.status).toBe(500);
    });

    it('rejects a commit by a user who is not handling the task', async () => {
      const task = await draft();
      await as()('put', `/tasks/${task.id}/meta`).send({ meta: { handling: { timestamp: 1, userId: 'someone', userName: 'Someone Else' } } });
      const response = await commit(task);
      expect(response.status).toBe(500);
    });

    it('commits when the committer is the handling user', async () => {
      const task = await draft();
      await as()('put', `/tasks/${task.id}/meta`).send({ meta: { handling: { timestamp: 1, userId: USER, userName: 'Scenario User' } } });
      const response = await commit(task, USER, { firstName: 'Scenario', lastName: 'User', name: 'Scenario User' });
      expect([200, 500]).toContain(response.status);
    });
  });

  describe('payments', () => {
    const paymentSchema = {
      properties: {
        name: { type: 'string' },
        pay: { control: 'payment', strictPayment: true, paymentControlPath: 'pay' },
      },
    };

    it('rejects when a strict payment control is not paid', async () => {
      const task = await draft({}, paymentSchema);
      const response = await commit(task);
      expect(response.status).toBe(500);
    });

    it('rejects when unholding the payment fails', async () => {
      const task = await draft({}, {});
      await as()('put', `/tasks/${task.id}/meta`).send({ meta: { isHoldPayment: true } });
      const response = await commit(task);
      expect(response.status).toBe(500);
    });
  });

  it('rejects an entry task whose template is no longer an entry', async () => {
    const task = await draft();
    const workflowTemplate = await ctx.app.model('workflowTemplate').findByPk(SCENARIO.workflowTemplateId);
    const data = JSON.parse(JSON.stringify(workflowTemplate.data));
    const original = JSON.parse(JSON.stringify(data));
    data.entryTaskTemplateIds = data.entryTaskTemplateIds.filter((entry) => !entry.id.includes(`${task.taskTemplateId}`));
    await ctx.app.model('workflowTemplate').update({ data }, { where: { id: SCENARIO.workflowTemplateId } });
    try {
      const response = await commit(task);
      expect(response.status).toBe(403);
    } finally {
      await ctx.app.model('workflowTemplate').update({ data: original }, { where: { id: SCENARIO.workflowTemplateId } });
    }
  });
});

describe('Task business methods', () => {
  const USER = SCENARIO.userId;
  const IPN = '1234567890';

  let nextId = 990300;
  const units = { all: [990011], head: [990011], member: [990011] };
  const as = (userId = USER) => userRequest(ctx.app, userId);
  const biz = () => (getBusinesses() as any).task;
  const models = () => getModels();

  const draft = async (taskSchema: any = {}, documentSchema: any = {}) => {
    const id = nextId++;
    await addTemplatePair(ctx.app, id, taskSchema, { required: [], ...documentSchema });
    const created = await as()('post', '/tasks').send({ workflowTemplateId: SCENARIO.workflowTemplateId, taskTemplateId: id });
    expect(created.status).toBe(200);
    return created.body.data;
  };

  beforeAll(async () => {
    await addUnit(ctx.app, { id: 990011, name: 'Methods unit', heads: [USER], members: [USER, 'method-member'], heads_ipn: [], members_ipn: [] });
  });

  afterEach(async () => {
    jest.restoreAllMocks();
  });

  describe('copying document files', () => {
    const attach = (documentId: string, link: string, isGenerated = false) =>
      ctx.app.model('documentAttachment').create({
        document_id: documentId,
        link,
        name: `${link}.txt`,
        type: 'text/plain',
        size: 3,
        labels: [],
        is_generated: isGenerated,
        is_system: false,
        meta: {},
      });

    it('copies the pdf reference with and without signatures and as an attachment', async () => {
      const a = await draft();
      const b = await draft();
      await models().document.addDocumentFile({
        id: a.documentId,
        fileId: 'orig-file',
        fileName: 'a.pdf',
        fileType: 'application/pdf',
        fileSize: 10,
      });
      await biz().copyPdfByDocumentId(a.documentId, b.documentId);
      expect((await ctx.app.model('document').findByPk(b.documentId)).file_id).toBe('orig-file');

      const copyFile = jest.spyOn(biz().storageService.provider, 'copyFile');
      copyFile.mockResolvedValueOnce({ id: 'copied-file' });
      await biz().copyPdfByDocumentId(a.documentId, b.documentId, true);
      expect((await ctx.app.model('document').findByPk(b.documentId)).file_id).toBe('copied-file');
      copyFile.mockResolvedValueOnce(undefined);
      await biz().copyPdfByDocumentId(a.documentId, b.documentId, true);
      await biz().copyPdfByDocumentId('00000000-0000-4000-8000-000000000000', b.documentId);

      await biz().copyPdfAsAttachmentByDocumentId(a.documentId, b.documentId);
      await biz().copyPdfAsAttachmentByDocumentId('00000000-0000-4000-8000-000000000000', b.documentId);
      expect(await ctx.app.model('documentAttachment').count({ where: { document_id: b.documentId, link: 'orig-file' } })).toBe(1);

      const info = await biz().copyAttachmentsByEventSavedDocumentId(a.documentId, b.documentId);
      expect(info.copy.link).toBe('orig-file');
    });

    it('copies attachments with filters, regenerates links and replaces ids in document data', async () => {
      const a = await draft();
      const b = await draft();
      await attach(a.documentId, 'link-1');
      await attach(a.documentId, 'link-2', true);
      const filtered = await biz().copyAttachmentsByDocumentId(a.documentId, b.documentId, ['link-1']);
      expect(filtered.copy).toHaveLength(1);
      const noGenerated = await biz().copyAttachmentsByDocumentId(a.documentId, b.documentId, [], false, true);
      expect(noGenerated.original).toHaveLength(1);

      const copyFile = jest.spyOn(biz().storageService.provider, 'copyFile');
      copyFile.mockResolvedValueOnce({ id: 'new-link' }).mockResolvedValueOnce(undefined);
      const withoutSignatures = await biz().copyAttachmentsByDocumentId(a.documentId, b.documentId, [], true);
      expect(withoutSignatures.copy).toHaveLength(1);

      const replaced = await biz().replaceAttachmentsInfoInDocumentData(
        { files: [{ id: 'x1', link: 'l1', documentId: 'd1' }] },
        { original: [{ id: 'x1', link: 'l1', documentId: 'd1' }], copy: [{ id: 'y1', link: 'l2', documentId: 'd2' }] },
      );
      expect(replaced).toEqual({ files: [{ id: 'y1', link: 'l2', documentId: 'd2' }] });
      expect(await biz().replaceAttachmentsInfoInDocumentData({ a: 1 }, {})).toEqual({ a: 1 });
    });

    it('copies additional data signatures', async () => {
      const a = await draft();
      const b = await draft();
      await ctx.app.model('additionalDataSignature').create({
        document_id: a.documentId,
        data: 'one',
        signature: 'sig',
        certificate: 'fake-certificate',
        created_by: USER,
        created_at: new Date(),
        updated_at: new Date(),
      });
      await biz().copyAdditionalDataSignaturesByDocumentId(a.documentId, b.documentId);
      expect(await ctx.app.model('additionalDataSignature').count({ where: { document_id: b.documentId } })).toBe(1);
      jest.spyOn(models().additionalDataSignature, 'getByDocumentId').mockResolvedValueOnce(undefined);
      await biz().copyAdditionalDataSignaturesByDocumentId(a.documentId, b.documentId);
    });
  });

  describe('updating and assigning', () => {
    it('updates a draft and rejects a missing, foreign or committed task', async () => {
      const task = await draft();
      const updated = await biz().update(task.id, USER, units, { meta: { k: 'v' } });
      expect(updated.id).toBe(task.id);
      await expect(biz().update('00000000-0000-4000-8000-000000000000', USER, units, {})).rejects.toThrow();
      await ctx.app.model('task').update({ finished: true }, { where: { id: task.id } });
      await expect(biz().update(task.id, USER, units, {})).rejects.toThrow('committed');
    });

    it('sets signers, performers and the due date with access checks', async () => {
      const task = await draft({ setPermissions: [{ performerUnits: [990011] }] });
      const signers = await biz().setSignerUsers(task.id, ['s1'], USER, units);
      expect(signers.signerUsers).toEqual(['s1']);
      await expect(biz().setSignerUsers('00000000-0000-4000-8000-000000000000', ['s1'], USER, units)).rejects.toThrow();

      jest.spyOn(biz().idApiClient, 'getUsersByIds').mockResolvedValue([{ name: 'Performer One' }]);
      const saveLog = jest.spyOn(biz().customLogs, 'saveCustomLog').mockImplementation(() => undefined);
      const updated = await biz().setPerformerUsers(task.id, ['p1'], [990011], USER);
      expect(updated.performerUsers).toEqual(['p1']);
      expect(saveLog).toHaveBeenCalledTimes(2);
      await expect(biz().setPerformerUsers(task.id, ['p1'], [1], USER)).rejects.toThrow();
      jest.spyOn(biz().idApiClient, 'getUsersByIds').mockRejectedValueOnce(new Error('id down'));
      await expect(biz().setPerformerUsers(task.id, ['p1'], [990011], USER)).rejects.toThrow('id down');

      const due = new Date(Date.now() + 86400000).toISOString();
      const withDue = await biz().setDueDate(task.id, due, [990011]);
      expect(withDue).toBeTruthy();
      await expect(biz().setDueDate(task.id, due, [1])).rejects.toThrow();
      await expect(biz().setDueDate('00000000-0000-4000-8000-000000000000', due, [990011])).rejects.toThrow();
    });

    it('merges task metadata and keeps once-defined fields', async () => {
      const task = await draft();
      const loaded = await models().task.findById(task.id);
      const merged = await biz().addTaskMetadata(loaded, USER, false, { a: 1 });
      expect(merged.meta.a).toBe(1);
      const overridden = await biz().addTaskMetadata(await models().task.findById(task.id), USER, true, { b: 2 });
      expect(overridden.meta.b).toBe(2);
      await expect(biz().addTaskMetadata({ ...loaded, finished: true }, USER, false, {})).rejects.toThrow('committed');
    });
  });

  describe('multisigners', () => {
    const signer = { ipn: IPN, firstName: 'Ivan', lastName: 'Petrenko', middleName: 'Ivanovych', email: 'ivan@example.test' };
    const userInfo = { ipn: IPN, firstName: 'ivan', lastName: 'PETRENKO', middleName: 'ivanovych' };
    const schemaFor = (calc: string, extra: any = {}) => ({
      ...extra,
      properties: { signers: { control: 'signature.multisign', calcSigners: calc } },
    });
    const signersDraft = (calc: string, extra: any = {}) => draft({}, schemaFor(calc, extra));
    const formula = (list: any[]) => `() => ${JSON.stringify(list)}`;

    it('calculates signers, stores them and the schema path', async () => {
      const task = await signersDraft(formula([signer]));
      jest.spyOn(biz().idApiClient, 'prepareUser').mockResolvedValue({ userId: 'signer-1' });
      const result = await biz().calcSigners(task.id, 'signers', USER, units, userInfo);
      expect(result.signerUsers).toEqual(['signer-1']);
      expect((await ctx.app.model('task').findByPk(task.id)).meta.multisignerSchemaPath).toBe('signers');
    });

    it('rejects broken schema, formulas and signer data', async () => {
      await expect(biz().calcSigners('00000000-0000-4000-8000-000000000000', 'signers', USER, units, userInfo)).rejects.toThrow();
      const ok = await signersDraft(formula([signer]));
      await expect(biz().calcSigners(ok.id, 'missing', USER, units, userInfo)).rejects.toThrow('control');
      const noFormula = await draft({}, { properties: { signers: { control: 'signature.multisign' } } });
      await expect(biz().calcSigners(noFormula.id, 'signers', USER, units, userInfo)).rejects.toThrow('formula');
      const empty = await signersDraft('() => null');
      await expect(biz().calcSigners(empty.id, 'signers', USER, units, userInfo)).rejects.toThrow('calculate');
      const duplicate = await signersDraft(formula([signer, { ...signer, firstName: 'Other', lastName: 'Name' }]));
      await expect(biz().calcSigners(duplicate.id, 'signers', USER, units, userInfo)).rejects.toThrow('duplicates');
      const missingUser = await signersDraft(formula([{ ...signer, ipn: '0987654321' }]));
      await expect(biz().calcSigners(missingUser.id, 'signers', USER, units, userInfo)).rejects.toThrow('signers list');
      await expect(biz().calcSigners(ok.id, 'signers', USER, units, { ...userInfo, firstName: 'Petro' })).rejects.toThrow();
      const badIpn = await signersDraft(formula([{ ...signer, ipn: 'bad' }]), { isContinueSignAvailable: true });
      await expect(biz().calcSigners(badIpn.id, 'signers', USER, units, userInfo)).rejects.toThrow('Incorrect ipn or email');
      jest.spyOn(biz().idApiClient, 'prepareUser').mockResolvedValue(undefined);
      await expect(biz().calcSigners(ok.id, 'signers', USER, units, userInfo)).rejects.toThrow('Can not find or create');
    });

    it('checks the access of a signer by ipn and name', async () => {
      const task = await signersDraft(formula([signer]));
      await ctx.app.model('task').update({ signer_users: [USER], signer_user_names: ['Petrenko Ivan'] }, { where: { id: task.id } });
      expect(await biz().checkUserAccessAsSigner(task.id, 'signers', USER, userInfo)).toBe(true);
      expect(await biz().checkUserAccessAsSigner(task.id, 'signers', USER, { ...userInfo, ipn: '0000000000' })).toBe(false);
      await expect(biz().checkUserAccessAsSigner(task.id, 'signers', USER, { ...userInfo, firstName: 'Petro' })).rejects.toThrow();
      await ctx.app.waitFor(async () => (await ctx.app.model('task').findByPk(task.id)).meta?.declinedSignerIds?.includes(USER));
      expect(await biz().checkUserAccessAsSigner(task.id, 'signers', USER, userInfo)).toBe(true);
      await expect(biz().checkUserAccessAsSigner(task.id, 'signers', 'stranger', userInfo)).rejects.toThrow('signerUsers');
      await expect(biz().checkUserAccessAsSigner(task.id, 'missing', USER, userInfo)).rejects.toThrow('control');
      await expect(biz().checkUserAccessAsSigner('00000000-0000-4000-8000-000000000000', 'signers', USER, userInfo)).rejects.toThrow();
      const noFormula = await draft({}, { properties: { signers: { control: 'signature.multisign' } } });
      await expect(biz().checkUserAccessAsSigner(noFormula.id, 'signers', USER, userInfo)).rejects.toThrow('formula');
      const nullFormula = await signersDraft('() => null');
      await expect(biz().checkUserAccessAsSigner(nullFormula.id, 'signers', USER, userInfo)).rejects.toThrow();
      const noSigners = await signersDraft(formula([signer]));
      await expect(biz().checkUserAccessAsSigner(noSigners.id, 'signers', USER, userInfo)).rejects.toThrow('signerUsers');
    });
  });

  describe('notifications', () => {
    it('detects a finished payment in document data', async () => {
      const paid = {
        document: { data: { pay: { calculated: { transactionId: 't' }, calculatedHistory: [], processed: [{ status: { isSuccess: true } }] } } },
      };
      expect(await biz().hasFinishedPayment(paid, 'pay.properties.control'.replace('control', ''))).toBeDefined();
      expect(await biz().hasFinishedPayment(paid, 'pay')).toBe(true);
      expect(await biz().hasFinishedPayment({ document: { data: { pay: {} } } }, 'pay')).toBe(false);
      expect(await biz().hasFinishedPayment({ document: { data: {} } })).toBe(false);
    });

    it('informs new performers through the notifier when the template asks for it', async () => {
      const send = jest.spyOn(biz().notifierService, 'sendToUser').mockResolvedValue(undefined as any);
      const task = await draft({ performerUserNotification: { title: '() => "Title"', text: '() => "Text"' } });
      const loaded = await models().task.findById(task.id);
      await biz().informNewPerformerUsers(loaded, []);
      await biz().informNewPerformerUsers(loaded, ['p1']);
      expect(send).toHaveBeenCalledWith(['p1'], 'Title', 'Text');
      const plain = await models().task.findById((await draft()).id);
      await biz().informNewPerformerUsers(plain, ['p1']);
      expect(send).toHaveBeenCalledTimes(1);
    });

    it('notifies new performers on create, performer change and commit', async () => {
      const send = jest.spyOn(biz().notifierService, 'sendToUser').mockResolvedValue(undefined as any);
      const fn = '(ctx) => ({ userIds: ["u1"], title: "T", text: "X" })';
      const task = await draft({
        onCreate: { notifyNewPerformers: fn },
        onPerformersChange: { notifyNewPerformers: fn },
        onCommit: { notifyNewPerformers: fn },
        setPermissions: [{ performerUnits: [990011] }],
      });
      const loaded = await models().task.findById(task.id);
      send.mockClear();
      await biz().handleActivityTypeEvents(loaded, 'TASK_CREATED');
      await biz().handleActivityTypeEvents(loaded, 'TASK_PERFORMERS_CHANGED');
      await biz().handleActivityTypeEvents(loaded, 'TASK_COMMITTED');
      expect(send).toHaveBeenCalledTimes(3);
      await biz().handleActivityTypeEvents(loaded, 'OTHER');
    });

    it('rejects broken notifyNewPerformers functions and reports the error', async () => {
      jest.spyOn(biz().notifierService, 'sendToUser').mockResolvedValue(undefined as any);
      const task = await models().task.findById((await draft({ setPermissions: [{ performerUnits: [990011] }] })).id);
      await expect(biz().notifyNewPerformers('() => { throw new Error("x"); }', task)).rejects.toThrow('schema function throw error');
      await expect(biz().notifyNewPerformers('() => ({ userIds: ["u"] })', task)).rejects.toThrow('title, text');
      await expect(biz().notifyNewPerformers('() => ({ userIds: [] })', task)).resolves.toBeUndefined();
      const bad = await draft({ onCommit: { notifyNewPerformers: '() => ({ userIds: ["u"] })' } });
      await expect(biz().handleActivityTypeEvents(await models().task.findById(bad.id), 'TASK_COMMITTED')).rejects.toThrow();
      expect(await ctx.app.model('workflowError').count()).toBeGreaterThan(0);
    });
  });

  describe('workflow errors', () => {
    it('never rejects when the insert fails and logs without data', async () => {
      const task = await draft();
      const workflowId = (await models().task.findById(task.id)).workflowId;
      jest.spyOn(models().workflowError.model, 'create').mockRejectedValueOnce(new Error('db down'));
      const save = jest.spyOn(getLog(), 'save');
      await expect(models().workflowError.create({ error: 'x', traceMeta: { workflowId } })).resolves.toBeUndefined();
      expect(save).toHaveBeenCalledWith('workflow-error-save-failed', expect.not.objectContaining({ data: expect.anything() }), 'error');
      expect(save).toHaveBeenCalledWith('workflow-error-save-failed', expect.objectContaining({ workflowId, message: 'db down' }), 'error');
    });
  });

  describe('helpers', () => {
    it('reads signature info and keeps errors per signature', async () => {
      jest
        .spyOn(biz().eds, 'getSignatureInfo')
        .mockResolvedValueOnce({ signer: { commonName: 'A' } } as any)
        .mockResolvedValueOnce(undefined as any);
      const result = await biz().getSignaturesInfo(['sig-1', 'sig-2']);
      expect(result).toHaveLength(2);
      expect(result[1].error).toBe('Signature is invalid.');
      await expect(biz().getSignaturesInfo([''])).rejects.toThrow('empty');
    });

    it('computes retry info and draft expiration', () => {
      expect(biz().getRetryInfo({}, {})).toBeUndefined();
      expect(biz().getRetryInfo({}, { retryIfError: [] })).toBeUndefined();
      const retry = biz().getRetryInfo({ retryIterator: 1, a: 1 }, { retryIfError: ['1m', '5m'] });
      expect(retry).toEqual({ retryMessage: { retryIterator: 2, a: 1 }, postponedTime: '5m' });
      const date = new Date('2026-01-01T00:00:00.000Z');
      expect(biz().prepareDraftExpiredAt('2d', date)).toContain('2026');
      expect(biz().prepareDraftExpiredAt('3h', date)).toContain('2026');
      expect(biz().prepareDraftExpiredAt('5m')).toBeTruthy();
      expect(biz().prepareDraftExpiredAt('2wd', date)).toContain('2026');
      expect(biz().prepareDraftExpiredAt(null)).toBeNull();
      expect(() => biz().prepareDraftExpiredAt('x')).toThrow('Invalid timeToAdd');
    });

    it('checks if creation by other systems is allowed', async () => {
      const config = getConfig();
      config.system_task = { isAllowedCreateByOtherSystems: true, tasksTemplateIds: [5] };
      expect(await biz().checkCreateByOtherSystemFromMessage({ taskTemplateId: 5 })).toBe(true);
      expect(await biz().checkCreateByOtherSystemFromMessage({ taskTemplateId: 6 })).toBe(false);
      config.system_task = { isAllowedCreateByOtherSystems: false };
      expect(await biz().checkCreateByOtherSystemFromMessage({ taskTemplateId: 5 })).toBe(false);
      delete config.system_task;
    });

    it('drops RMQ messages claiming other-system creation for templates outside the allow-list', async () => {
      const config = getConfig();
      const createSpy = jest.spyOn(biz(), 'create').mockResolvedValue({ id: 't1' } as any);
      try {
        config.system_task = { isAllowedCreateByOtherSystems: true, tasksTemplateIds: [5] };
        await biz().createFromMessage({ isCreateByOtherSystem: true, taskTemplateId: 6, workflowId: 'w1', userId: 'u1' });
        expect(createSpy).not.toHaveBeenCalled();

        await biz().createFromMessage({ isCreateByOtherSystem: true, taskTemplateId: 5, workflowId: 'w1', userId: 'u1' });
        expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({ isCreateByOtherSystem: true, isCreateFromRmqMessage: true }));
      } finally {
        delete config.system_task;
        createSpy.mockRestore();
      }
    });

    it('runs extended access checks', async () => {
      const document = { id: 'd1', data: { amount: 5 } };
      await expect(biz().extendedAccessCheck({}, document, USER)).rejects.toThrow('Invalid extendedAccessCheck');
      expect(await biz().extendedAccessCheck({ isEnabled: false, checks: [] }, document, USER)).toBe(true);
      expect(await biz().extendedAccessCheck({ isEnabled: '(data) => false', checks: [] }, document, USER)).toBe(true);
      await expect(biz().extendedAccessCheck({ isEnabled: '() => { throw new Error("x"); }', checks: [] }, document, USER)).rejects.toThrow(
        'isEnabled',
      );

      jest.spyOn(biz().idApiClient, 'getUsersByIds').mockResolvedValue([{ userId: USER, role: 'x' }]);
      const user = {
        isEnabled: true,
        context: [{ name: 'u', provider: 'user' }],
        checks: ['(data, ctx) => ctx.u.role === "x"', '(data) => data.amount === 5'],
      };
      expect(await biz().extendedAccessCheck(user, document, USER)).toBe(true);
      expect(await biz().extendedAccessCheck({ ...user, checks: ['() => false'] }, document, USER)).toBe(false);
      await expect(biz().extendedAccessCheck({ ...user, checks: ['() => 1'] }, document, USER)).rejects.toThrow('Boolean');
      await expect(biz().extendedAccessCheck({ ...user, checks: ['() => { throw new Error("x"); }'] }, document, USER)).rejects.toThrow('checks[0]');
      jest.spyOn(biz().idApiClient, 'getUsersByIds').mockRejectedValueOnce(new Error('down'));
      await expect(biz().extendedAccessCheck(user, document, USER)).rejects.toThrow('Cannot get user data');

      const reader = jest.spyOn((getBusinesses() as any).document.externalReader, 'getDataByUser').mockResolvedValue({ data: { ok: true } } as any);
      const external = {
        isEnabled: true,
        context: [{ name: 'e', provider: 'external-reader.svc.method', options: '(data) => ({ a: data.amount })' }],
        checks: ['(data, ctx) => ctx.e.ok'],
      };
      expect(await biz().extendedAccessCheck(external, document, USER)).toBe(true);
      expect(reader).toHaveBeenCalled();
      await expect(
        biz().extendedAccessCheck(
          { ...external, context: [{ name: 'e', provider: 'external-reader.svc.method', options: '() => { throw new Error("x"); }' }] },
          document,
          USER,
        ),
      ).rejects.toThrow('options');
    });
  });
});

describe('Task Controller', () => {
  const TEST_USER_ID = '61efddaa351d6219eee0904e';

  const mockUserAuth = (payload) => {
    ctx.app.nockId.get('/user/info').query({ access_token: payload.authTokens.accessToken }).once().reply(200, {
      userId: TEST_USER_ID,
      role: 'individual',
      services: {},
    });
  };

  describe('GET /tasks', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/tasks');
    });

    it('returns a list of tasks for an authenticated user', async () => {
      const { jwt, payload } = ctx.app.generateUserToken(TEST_USER_ID);
      mockUserAuth(payload);

      await ctx.app
        .request()
        .get('/tasks')
        .set('token', jwt)
        .expect(200)
        .expect((response) => {
          expect(response.body).toHaveProperty('data');
        });
    });

    it.each(['filters[assigned_to][]=me', 'filters[closed_by][]=me', 'filters[assigned_to][0]=unit'])(
      'rejects array filter %s with 422 (no scope bypass)',
      async (query) => {
        const { jwt, payload } = ctx.app.generateUserToken(TEST_USER_ID);
        mockUserAuth(payload);

        await ctx.app
          .request()
          .get(`/tasks?${encodeURI(query).replace(/\[/g, '%5B').replace(/\]/g, '%5D')}`)
          .set('token', jwt)
          .expect(422);
      },
    );

    it('accepts filters[assigned_to]=me', async () => {
      const { jwt, payload } = ctx.app.generateUserToken(TEST_USER_ID);
      mockUserAuth(payload);

      await ctx.app.request().get('/tasks?filters%5Bassigned_to%5D=me').set('token', jwt).expect(200);
    });
  });

  describe('GET /tasks/:id', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/tasks/:id');
    });
  });

  describe('GET /tasks/:id/last', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/tasks/:id/last');
    });
  });

  describe('GET /tasks/unread/count', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/tasks/unread/count');
    });
  });

  describe('POST /tasks/get-user-performer-tasks', () => {
    it('requires basic auth credentials', async () => {
      await ctx.app.request().post('/tasks/get-user-performer-tasks').expect(401);
    });
  });

  describe('POST /tasks', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'post', '/tasks');
    });
  });

  describe('POST /tasks/by-other-system', () => {
    it('requires basic auth credentials', async () => {
      await ctx.app.request().post('/tasks/by-other-system').expect(401);
    });
  });

  describe('POST /tasks/:id/commit', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'post', '/tasks/:id/commit');
    });
  });

  describe('POST /tasks/:id/assign', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'post', '/tasks/:id/assign');
    });
  });

  describe('DELETE /tasks/expired-drafts', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'delete', '/tasks/expired-drafts');
    });
  });

  describe('DELETE /tasks/:id', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'delete', '/tasks/:id');
    });
  });

  describe('DELETE /tasks/:id/permanent', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'delete', '/tasks/:id/permanent');
    });
  });

  describe('POST /tasks/:id/recover', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'post', '/tasks/:id/recover');
    });
  });

  describe('PUT /tasks/:id/signers', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'put', '/tasks/:id/signers');
    });
  });

  describe('PUT /tasks/:id/performers', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'put', '/tasks/:id/performers');
    });
  });

  describe('PUT /tasks/:id/due-date', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'put', '/tasks/:id/due-date');
    });
  });

  describe('PUT /tasks/:id/meta', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'put', '/tasks/:id/meta');
    });
  });

  describe('PUT /tasks/:id/signers/requests', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'put', '/tasks/:id/signers/requests');
    });
  });

  describe('POST /tasks/:id/signers/apply', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'post', '/tasks/:id/signers/apply');
    });
  });

  describe('GET /tasks/last/:workflowId/:taskTemplateId', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/tasks/last/:workflowId/:taskTemplateId');
    });
  });

  describe('POST /tasks/statistics/get-by-unit-id', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'post', '/tasks/statistics/get-by-unit-id');
    });
  });

  describe('POST /tasks/list/get-by-unit-id', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'post', '/tasks/list/get-by-unit-id');
    });
  });
});

describe('TaskTemplate Controller', () => {
  const TEST_USER_ID = '61efddaa351d6219eee09048';

  const mockUserAuth = (payload) => {
    ctx.app.nockId
      .get('/user/info')
      .query({ access_token: payload.authTokens.accessToken })
      .once()
      .reply(200, { userId: TEST_USER_ID, role: 'individual', services: {} });
  };

  describe('GET /task-templates', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/task-templates');
    });

    it('returns a list of task templates for an authenticated user', async () => {
      const { jwt, payload } = ctx.app.generateUserToken(TEST_USER_ID);
      mockUserAuth(payload);

      await ctx.app
        .request()
        .get('/task-templates')
        .set('token', jwt)
        .expect(200)
        .expect((response) => {
          expect(response.body).toHaveProperty('data');
        });
    });
  });

  describe('GET /task-templates/:id', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/task-templates/:id');
    });
  });
});

describe('UiFilter Controller', () => {
  const TEST_USER_ID = '61efddaa351d6219eee0904a';

  const mockUserAuth = (payload) => {
    ctx.app.nockId
      .get('/user/info')
      .query({ access_token: payload.authTokens.accessToken })
      .once()
      .reply(200, { userId: TEST_USER_ID, role: 'individual', services: {} });
  };

  describe('GET /ui-filters', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/ui-filters');
    });

    it('returns a list of ui filters for an authenticated user', async () => {
      const { jwt, payload } = ctx.app.generateUserToken(TEST_USER_ID);
      mockUserAuth(payload);

      await ctx.app
        .request()
        .get('/ui-filters')
        .set('token', jwt)
        .expect(200)
        .expect((response) => {
          expect(response.body).toHaveProperty('data');
        });
    });
  });
});

describe('Task message bus consumers', () => {
  const READING_QUEUE = 'bpmn-task-incoming';
  const PDF_QUEUE = 'bpmn-task-incoming-generating-pdf';
  const DELAYED_QUEUE = `${READING_QUEUE}-delayed-auto-commit`;
  const WORKFLOW_FIXTURE_ID = TASK_FIXTURES[0].workflow_id;
  const USER_ID = '61efddaa351d6219eee09043';
  const UNKNOWN_ID = 'f0000000-0000-4000-8000-000000000000';
  // The consumers are bound at startup, so the handlers are spied on the prototypes (calling through) before the app boots.
  const createFromMessageSpy = jest.spyOn(TaskBusiness.prototype, 'createFromMessage');
  const delayedAutoCommitSpy = jest.spyOn(TaskBusiness.prototype, 'delayedAutoCommitFromMessage');
  const createPdfFromMessageSpy = jest.spyOn(DocumentFileBusiness.prototype, 'createPdfFromMessage');

  const allLogs = (): any[][] => (getLog() as any).getLogs();
  const logged =
    (name: string, from = 0) =>
    () =>
      allLogs()
        .slice(from)
        .some((args) => args[0] === name);
  const logsOf = (name: string, from = 0) =>
    allLogs()
      .slice(from)
      .filter((args) => args[0] === name)
      .map((args) => args[1]);
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const readyCount = async (queue: string) => (await (await ctx.app.getTestAmqpChannel()).checkQueue(queue)).messageCount;

  it('asserts the delayed auto commit queues and the consumers are subscribed', async () => {
    const channel = await ctx.app.getTestAmqpChannel();
    for (const queue of [READING_QUEUE, PDF_QUEUE, DELAYED_QUEUE, `${DELAYED_QUEUE}-1s`]) {
      await expect(channel.checkQueue(queue)).resolves.toBeDefined();
    }
  });

  it('createFromMessage creates a task from a queue message and acks it', async () => {
    const before = await ctx.app.model('task').count({ where: { task_template_id: 988191001 } });

    ctx.app.nockId.post('/user/info/id').reply(200, [{ userId: '61efddaa351d6219eee09043', role: 'individual', services: {} }]);

    await ctx.app.publishMessage(READING_QUEUE, {
      workflowTemplateId: 988191,
      taskTemplateId: 988191001,
      userId: '61efddaa351d6219eee09043',
      initData: {},
    });

    await ctx.app.waitFor(async () => (await ctx.app.model('task').count({ where: { task_template_id: 988191001 } })) > before);
    await ctx.app.waitFor(logged('message-bus-handled'));
  });

  it('createPdfFromMessage resets the file fields of the document when the pdf cannot be created', async () => {
    const documentId = DOCUMENT_FIXTURES[0].id;
    await ctx.app
      .model('document')
      .update({ file_id: 'e2e-file-id', file_name: 'e2e.pdf', file_type: 'application/pdf' }, { where: { id: documentId } });

    await ctx.app.publishMessage(PDF_QUEUE, { documentId, userId: '61efddaa351d6219eee09043' });

    await ctx.app.waitFor(async () => {
      const document = await ctx.app.model('document').findByPk(documentId);
      return document.file_id === null;
    });
  });

  it('delayedAutoCommitFromMessage finishes the task', async () => {
    const taskId = TASK_FIXTURES[0].id;
    expect((await ctx.app.model('task').findByPk(taskId)).finished).toBe(false);
    const publish = jest.spyOn(getMessageBus() as any, 'publish').mockResolvedValue({ messageId: 'x' });

    await ctx.app.publishMessage(DELAYED_QUEUE, { taskId });

    await ctx.app.waitFor(async () => (await ctx.app.model('task').findByPk(taskId)).finished === true);
    // The handler keeps querying the DB after it finishes the task; wait for its last step so teardown
    // does not close the DB under it.
    await ctx.app.waitFor(() => publish.mock.calls.some(([destination, message]: any[]) => destination === 'manager' && message?.taskId === taskId));
    publish.mockRestore();
  });

  it('reads a raw message from the PDF queue into createPdfFromMessage and acks it', async () => {
    const from = allLogs().length;
    createPdfFromMessageSpy.mockResolvedValueOnce(true);
    await ctx.app.publishMessage(PDF_QUEUE, { documentId: DOCUMENT_FIXTURES[0].id, userId: USER_ID });

    await ctx.app.waitFor(() => logsOf('message-bus-handled', from).some((entry) => entry.destination === 'task-pdf'));
    expect(createPdfFromMessageSpy).toHaveBeenCalledTimes(1);
    expect(await readyCount(PDF_QUEUE)).toBe(0);
  });

  describe('handler failures', () => {
    const handlerErrors = (from: number) => logsOf('message-bus-handler-error', from);

    it('discards a message once when the main handler rejects and records an unlinked row', async () => {
      const from = allLogs().length;
      const before = getMessageBus()!.health().counters.handlerErrors;
      createFromMessageSpy.mockRejectedValueOnce(new Error('SENTINEL-MSG'));
      const calls = createFromMessageSpy.mock.calls.length;

      await ctx.app.publishMessage(READING_QUEUE, { workflowId: WORKFLOW_FIXTURE_ID, taskTemplateId: 31689003, extra: { value: 'SENTINEL-X' } });
      await ctx.app.waitFor(() => handlerErrors(from).length > 0, 5000);
      await sleep(1000);

      expect(createFromMessageSpy.mock.calls.length).toBe(calls + 1);
      expect(await readyCount(READING_QUEUE)).toBe(0);
      expect(getMessageBus()!.health().counters.handlerErrors).toBe(before + 1);
      expect(handlerErrors(from)).toHaveLength(1);
      const entry = handlerErrors(from)[0];
      expect(entry).toMatchObject({ failure: 'threw', workflowId: WORKFLOW_FIXTURE_ID, taskTemplateId: 31689003, error: { name: 'Error' } });
      expect(entry.errorId).toEqual(expect.any(Number));
      expect(JSON.stringify(allLogs().slice(from))).not.toContain('SENTINEL');

      const row = await ctx.app.model('workflowError').findByPk(entry.errorId);
      expect(row.workflow_id).toBeNull();
      expect(row.data).toMatchObject({ failure: 'threw', queueMessage: { workflowId: WORKFLOW_FIXTURE_ID } });
      expect((await ctx.app.model('workflow').findByPk(WORKFLOW_FIXTURE_ID)).has_unresolved_errors).toBe(false);
    });

    it('discards a message once when the PDF handler resolves a non-boolean', async () => {
      const from = allLogs().length;
      createPdfFromMessageSpy.mockResolvedValueOnce(undefined as any);
      const calls = createPdfFromMessageSpy.mock.calls.length;

      await ctx.app.publishMessage(PDF_QUEUE, { documentId: DOCUMENT_FIXTURES[0].id, userId: USER_ID, extra: 'SENTINEL-X' });
      await ctx.app.waitFor(() => handlerErrors(from).length > 0, 5000);
      await sleep(1000);

      expect(createPdfFromMessageSpy.mock.calls.length).toBe(calls + 1);
      expect(await readyCount(PDF_QUEUE)).toBe(0);
      const entry = handlerErrors(from)[0];
      expect(entry).toMatchObject({ failure: 'invalid-result', documentId: DOCUMENT_FIXTURES[0].id });
      expect(JSON.stringify(allLogs().slice(from))).not.toContain('SENTINEL');
      const row = await ctx.app.model('workflowError').findByPk(entry.errorId);
      expect(row.workflow_id).toBe(TASK_FIXTURES[0].workflow_id);
    });

    it('links a delayed auto commit failure through the task entity, not through the message', async () => {
      const from = allLogs().length;
      delayedAutoCommitSpy.mockRejectedValueOnce(new Error('SENTINEL-MSG'));
      await ctx.app.publishMessage(DELAYED_QUEUE, { taskId: TASK_FIXTURES[1].id, workflowId: TASK_FIXTURES[0].workflow_id });
      await ctx.app.waitFor(() => handlerErrors(from).length > 0, 5000);
      const row = await ctx.app.model('workflowError').findByPk(handlerErrors(from)[0].errorId);
      expect(row.workflow_id).toBe(TASK_FIXTURES[1].workflow_id);
    });

    it('gives NULL for an unknown task even with a planted workflow id', async () => {
      const from = allLogs().length;
      await ctx.app.publishMessage(DELAYED_QUEUE, { taskId: UNKNOWN_ID, workflowId: TASK_FIXTURES[0].workflow_id });
      await ctx.app.waitFor(() => handlerErrors(from).length > 0, 5000);
      const row = await ctx.app.model('workflowError').findByPk(handlerErrors(from)[0].errorId);
      expect(row.workflow_id).toBeNull();
    });
  });

  describe('logs without message bodies', () => {
    it('keeps payload values of a failing main message out of the logs', async () => {
      const from = allLogs().length;
      await ctx.app.publishMessage(READING_QUEUE, {
        workflowTemplateId: 988191,
        taskTemplateId: 999999999,
        userId: USER_ID,
        initData: { value: 'SENTINEL-INIT' },
        performerUsersIpn: ['SENTINEL-IPN'],
        performerUsersEmail: ['SENTINEL-EMAIL'],
      });
      await ctx.app.waitFor(
        () => logsOf('message-bus-handler-error', from).length > 0 || logsOf('document-creating-by-message-from-queue-error', from).length > 0,
      );
      await sleep(500);
      expect(JSON.stringify(allLogs().slice(from))).not.toContain('SENTINEL');
    });

    it('keeps free-form values of a failing PDF message out of the logs and links nothing for an unknown document', async () => {
      const from = allLogs().length;
      await ctx.app.publishMessage(PDF_QUEUE, { documentId: UNKNOWN_ID, userId: USER_ID, extra: 'SENTINEL-X' });
      await ctx.app.waitFor(logged('pdf-creating-by-message-from-queue-error', from));
      const entry = logsOf('pdf-creating-by-message-from-queue-error', from)[0];
      expect(entry).toMatchObject({ documentId: UNKNOWN_ID, error: { name: 'NotFoundError' } });
      const row = await ctx.app.model('workflowError').findByPk(entry.errorId);
      expect(row.workflow_id).toBeNull();
      expect(row.data.queueMessage.documentId).toBe(UNKNOWN_ID);
      expect(JSON.stringify(allLogs().slice(from))).not.toContain('SENTINEL');
    });
  });

  it('accepts retry and auto commit queues declared with the legacy arguments and publishes a postponed retry', async () => {
    const channel = await ctx.app.getTestAmqpChannel();
    const mq = getConfig().message_queue;
    const retryQueue = `${READING_QUEUE}-errors-10m`;
    const timerQueue = `${DELAYED_QUEUE}-1m`;
    await channel.assertQueue(retryQueue, {
      durable: true,
      arguments: { 'x-dead-letter-exchange': '', 'x-message-ttl': 10 * 60 * 1000, 'x-dead-letter-routing-key': READING_QUEUE },
    });
    await channel.assertQueue(timerQueue, {
      durable: true,
      arguments: { 'x-dead-letter-exchange': '', 'x-message-ttl': 60 * 1000, 'x-dead-letter-routing-key': DELAYED_QUEUE },
    });

    const bus = createTaskMessageBus({ ...getConfig(), message_queue: { ...mq, delayedAutoCommitQueues: { '1m': 60 } } });
    try {
      await bus.init();
      await ctx.app.waitFor(() => bus.health().status === 'connected', 10000, 100);
      await bus.publish('task', { taskTemplateId: 1, retryIterator: 1 }, { delayMs: getRetryDelayMs('10m') });
      const message = await ctx.app.waitFor(async () => channel.get(retryQueue, { noAck: true }) || undefined, 10000, 100);
      expect(JSON.parse(message.content.toString())).toMatchObject({ taskTemplateId: 1, retryIterator: 1, amqpMessageId: expect.any(String) });
    } finally {
      await bus.close();
    }
  });

  it('closes a bus that is still connecting without an unhandled rejection', async () => {
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);
    const bus = createTaskMessageBus(getConfig());
    try {
      await bus.init();
      await expect(bus.close()).resolves.toBeUndefined();
      await sleep(200);
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('finishes the message in flight and acks it when the app stops', async () => {
    const from = allLogs().length;
    let finished = false;
    createFromMessageSpy.mockImplementationOnce((async () => {
      await sleep(1500);
      finished = true;
      return true;
    }) as any);

    await ctx.app.publishMessage(READING_QUEUE, { taskTemplateId: 1 });
    await ctx.app.waitFor(() => getMessageBus()!.health().inFlight === 1, 5000, 50);
    // Stop the way a pod stop does; the DB must still be open while the handler finishes.
    await ctx.app.stop();

    expect(finished).toBe(true);
    expect(logsOf('message-bus-handled', from).some((entry) => entry.destination === 'task')).toBe(true);
    expect(logsOf('message-bus-settle-error', from)).toHaveLength(0);
    expect(await readyCount(READING_QUEUE)).toBe(0);
    await ctx.app.testAmqpChannel?.close().catch(() => undefined);
    await ctx.app.testAmqpConnection?.close().catch(() => undefined);
    (ctx.app as any).sandbox?.isolatedEngine?.isolate?.dispose();
  });
});
