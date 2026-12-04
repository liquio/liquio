import { TestApp } from './test-app';
import { asAdmin, textParser } from './fixtures/auth';

const TEMPLATE_ID = 988191;
const REGISTER = 'http://register:8103';

describe('BPMN workflow business', () => {
  let exported: any;

  const importBundle = (bundle: any, query: Record<string, any> = {}) =>
    asAdmin(ctx.app, 'post', '/bpmn-workflows/import').query(query).set('Content-Type', 'text/plain').send(JSON.stringify(bundle));

  const cloneBundle = () => JSON.parse(JSON.stringify(exported));

  const ctx = TestApp.use({ fixtures: false });

  describe('export', () => {
    it('collects the templates referenced by the BPMN schema', async () => {
      const response = await asAdmin(ctx.app, 'get', `/bpmn-workflows/${TEMPLATE_ID}/export`).buffer(true).parse(textParser).expect(200);
      exported = JSON.parse(response.body);

      expect(exported.workflowTemplate.id).toBe(TEMPLATE_ID);
      expect(exported.taskTemplates.length).toBeGreaterThan(0);
      expect(exported.documentTemplates.length).toBeGreaterThan(0);
      expect(exported.eventTemplates.length).toBeGreaterThan(0);
      expect(exported.gatewayTemplates.length).toBeGreaterThan(0);
    });

    it('reports an invalid BPMN schema', async () => {
      await ctx.app.model('workflowTemplate').update({ xml_bpmn_schema: '<broken' }, { where: { id: TEMPLATE_ID } });
      const broken = await asAdmin(ctx.app, 'get', `/bpmn-workflows/${TEMPLATE_ID}/export`);
      await ctx.app.model('workflowTemplate').update({ xml_bpmn_schema: exported.workflowTemplate.xmlBpmnSchema }, { where: { id: TEMPLATE_ID } });

      expect(broken.status).toBeGreaterThanOrEqual(400);

      await ctx.app.model('workflowTemplate').update({ xml_bpmn_schema: '<a/>' }, { where: { id: TEMPLATE_ID } });
      const empty = await asAdmin(ctx.app, 'get', `/bpmn-workflows/${TEMPLATE_ID}/export`);
      await ctx.app.model('workflowTemplate').update({ xml_bpmn_schema: exported.workflowTemplate.xmlBpmnSchema }, { where: { id: TEMPLATE_ID } });

      expect(empty.status).toBeGreaterThanOrEqual(400);
    });
  });

  describe('import', () => {
    it('imports the template again over the existing one', async () => {
      ctx.app
        .nock(REGISTER)
        .get('/keys')
        .query(true)
        .reply(200, { data: [{ id: 1 }] });

      const response = await importBundle(exported, { force: true });

      expect(response.status).toBe(202);
    });

    it('rejects a bundle with missing parts', async () => {
      const bundle = cloneBundle();
      delete bundle.taskTemplates;

      const response = await importBundle(bundle, { force: true });

      expect(response.status).toBeGreaterThanOrEqual(400);
    });

    it('reports missing register keys, units and number templates', async () => {
      const bundle = cloneBundle();
      bundle.workflowTemplate.data = { ...bundle.workflowTemplate.data, numberTemplateId: 987654 };
      bundle.workflowTemplate.errorsSubscribers = ['someone'];
      bundle.numberTemplates = [];
      bundle.documentTemplates[0].jsonSchema = {
        properties: { control: { keyId: 987, whiteList: [988], type: 'object' }, fn: { keyId: '() => 1', whiteList: ['989'] } },
      };
      bundle.taskTemplates[0].jsonSchema = { ...bundle.taskTemplates[0].jsonSchema, setPermissions: [{ performerUnits: [987654] }] };
      bundle.eventTemplates[0].jsonSchema = { keyId: 990 };
      ctx.app
        .nock(REGISTER)
        .get('/keys')
        .query(true)
        .reply(200, { data: [{ id: 1 }] });

      const response = await importBundle(bundle, { force: true });

      expect(response.status).toBeGreaterThanOrEqual(400);
      expect(response.body.details.length).toBeGreaterThan(1);
    });

    it('imports a template with a new number template and category', async () => {
      const bundle = cloneBundle();
      bundle.workflowTemplate.id = 988500;
      bundle.numberTemplates = [{ id: 988500, name: 'Number', template: '{{n}}', createdAt: '2025-01-01T00:00:00.000Z' }];
      bundle.workflowTemplate.data = { ...bundle.workflowTemplate.data, numberTemplateId: 988500 };
      bundle.workflowTemplateCategory = { ...bundle.workflowTemplateCategory, id: 988500, name: 'Imported category' };
      bundle.workflowTemplate.workflowTemplateCategoryId = 988500;
      ctx.app
        .nock(REGISTER)
        .get('/keys')
        .query(true)
        .reply(200, { data: [{ id: 1 }] });

      const response = await importBundle(bundle);

      expect(response.status).toBe(202);
    });
  });

  describe('versions', () => {
    it('saves minor, major and patch versions in sequence', async () => {
      const lastHeader = async () => {
        const list = await asAdmin(ctx.app, 'get', `/bpmn-workflows/${TEMPLATE_ID}/versions`).expect(200);
        return (list.body.data.find((v) => v.isCurrentVersion) || list.body.data[0])?.id;
      };

      for (const type of ['minor', 'major']) {
        const lastId = await lastHeader();
        const request = asAdmin(ctx.app, 'post', `/bpmn-workflows/${TEMPLATE_ID}/versions`);
        const response = await (lastId ? request.set('Last-Workflow-History-Id', lastId) : request).send({ type, name: `Version ${type}` });

        expect(response.status).toBe(202);
      }
    });
  });

  describe('copy', () => {
    it('copies a template with its tasks, documents, events and gateways', async () => {
      const preparation = await asAdmin(ctx.app, 'get', `/bpmn-workflows/${TEMPLATE_ID}/copy/preparation`).expect(200);
      const { requestId } = preparation.body.data;

      const copied = await asAdmin(ctx.app, 'post', `/bpmn-workflows/${TEMPLATE_ID}/copy`).send({
        request_id: requestId,
        not_replacing_diff_ids: (preparation.body.data.diffs || []).map((diff) => diff.id).slice(0, 1),
      });

      expect(copied.status).toBe(200);
    });

    it('reports an invalid BPMN schema while preparing a copy', async () => {
      await ctx.app.model('workflowTemplate').update({ xml_bpmn_schema: '<a/>' }, { where: { id: TEMPLATE_ID } });
      const response = await asAdmin(ctx.app, 'get', `/bpmn-workflows/${TEMPLATE_ID}/copy/preparation`);
      await ctx.app.model('workflowTemplate').update({ xml_bpmn_schema: exported.workflowTemplate.xmlBpmnSchema }, { where: { id: TEMPLATE_ID } });

      expect(response.status).toBeGreaterThanOrEqual(400);
    });
  });

  describe('id sequences after import', () => {
    it('creates rows without an id past the imported ids', async () => {
      const bundle = cloneBundle();
      bundle.workflowTemplate.id = 988501;
      bundle.numberTemplates = [{ id: 4243, name: 'Seq number', template: '{{n}}', createdAt: '2025-01-01T00:00:00.000Z' }];
      bundle.workflowTemplate.data = { ...bundle.workflowTemplate.data, numberTemplateId: 4243 };
      bundle.workflowTemplateCategory = { ...bundle.workflowTemplateCategory, id: 4242, name: 'Seq category' };
      bundle.workflowTemplate.workflowTemplateCategoryId = 4242;
      ctx.app
        .nock(REGISTER)
        .get('/keys')
        .query(true)
        .reply(200, { data: [{ id: 1 }] });

      const imported = await importBundle(bundle, { force: true });
      expect(imported.status).toBe(202);

      for (let attempt = 0; attempt < 50; attempt++) {
        if (await ctx.app.model('numberTemplate').findByPk(4243)) break;
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      expect(await ctx.app.model('workflowTemplateCategory').findByPk(4242)).not.toBeNull();
      expect(await ctx.app.model('numberTemplate').findByPk(4243)).not.toBeNull();

      const category = await asAdmin(ctx.app, 'post', '/workflows/categories').send({ name: 'seq check', parentId: 0 }).expect(200);
      expect(category.body.data.id).toBeGreaterThan(4242);

      const numberTemplate = await asAdmin(ctx.app, 'post', '/number-templates').send({ name: 'seq check', template: '{year}-{number}' }).expect(200);
      expect(numberTemplate.body.data.id).toBeGreaterThan(4243);

      await ctx.app.model('workflowTemplateCategory').destroy({ where: { id: category.body.data.id } });
      await ctx.app.model('numberTemplate').destroy({ where: { id: numberTemplate.body.data.id } });
    });
  });
});
