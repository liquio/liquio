// Import.
import { TestApp, config } from './test_app';

describe('TemplatesController', () => {
  const ctx = TestApp.use();
  const token = 'persist-link-template-token';

  beforeEach(async () => {
    config.auth.tokens = [token];
    delete config.link_providers.external;
  });

  it('should reject templates endpoints without token', async () => {
    await ctx.setup();

    const response = await ctx.app.request().get('/templates').expect(401);
    expect(response.body).toEqual({
      error: {
        message: 'Incorrect basic auth token.',
      },
    });
  });

  it('should not register template write routes when the external provider is off', async () => {
    await ctx.setup();

    await ctx.app.request().post('/templates').set('token', token).send({ name: 'x', method: 'getRecord' }).expect(404);
    await ctx.app.request().put('/templates/1').set('token', token).send({ name: 'x' }).expect(404);
    await ctx.app.request().delete('/templates/1').set('token', token).expect(404);
    await ctx.app.request().get('/templates').set('token', token).expect(200);
  });

  it('should require a token for template write routes when the external provider is on', async () => {
    config.link_providers.external = { register: { url: 'http://127.0.0.1:1' } };
    await ctx.setup();

    await ctx.app.request().post('/templates').send({ name: 'x', method: 'getRecord' }).expect(401);
    await ctx.app.request().put('/templates/1').send({ name: 'x' }).expect(401);
    await ctx.app.request().delete('/templates/1').expect(401);
  });

  it('should reject invalid jsonMap on template create and update', async () => {
    config.link_providers.external = { register: { url: 'http://127.0.0.1:1' } };
    await ctx.setup();

    const base = { name: 'bad-map', method: 'getRecord', html: '', pdf: '' };
    for (const jsonMap of [{ a: 1 }, { a: { b: 'c' } }, ['x'], 'str', { a: 'x'.repeat(10001) }]) {
      await ctx.app
        .request()
        .post('/templates')
        .set('token', token)
        .send({ ...base, jsonMap })
        .expect(400);
      await ctx.app
        .request()
        .put('/templates/1')
        .set('token', token)
        .send({ ...base, jsonMap })
        .expect(400);
    }
  });

  it('should perform full templates CRUD flow', async () => {
    config.link_providers.external = { register: { url: 'http://127.0.0.1:1' } };
    await ctx.setup();

    const createPayload = {
      name: 'invoice-template',
      method: 'getRecord',
      html: '<h1>{{record.number}}</h1>',
      pdf: '<h1>PDF {{record.number}}</h1>',
      jsonMap: {
        number: 'number',
      },
      options: {
        pdfOptions: {
          format: 'A4',
        },
      },
    };

    // Create.
    const createResponse = await ctx.app.request().post('/templates').set('token', token).send(createPayload).expect(200);

    expect(createResponse.body).toEqual({
      data: {
        id: expect.any(Number),
        name: createPayload.name,
        method: createPayload.method,
        html: createPayload.html,
        pdf: createPayload.pdf,
        jsonMap: createPayload.jsonMap,
        options: createPayload.options,
      },
    });

    const templateId = createResponse.body.data.id;

    // Read all.
    const listResponse = await ctx.app.request().get('/templates').set('token', token).expect(200);
    expect(listResponse.body).toEqual({
      data: expect.arrayContaining([
        {
          id: templateId,
          name: createPayload.name,
          method: createPayload.method,
        },
      ]),
    });

    // Read by id.
    const getResponse = await ctx.app.request().get(`/templates/${templateId}`).set('token', token).expect(200);
    expect(getResponse.body).toEqual({
      data: {
        id: templateId,
        name: createPayload.name,
        method: createPayload.method,
        html: createPayload.html,
        pdf: createPayload.pdf,
        jsonMap: createPayload.jsonMap,
        options: createPayload.options,
      },
    });

    // Update.
    const updatePayload = {
      ...createPayload,
      name: 'invoice-template-updated',
      html: '<h1>UPDATED {{record.number}}</h1>',
    };

    const updateResponse = await ctx.app.request().put(`/templates/${templateId}`).set('token', token).send(updatePayload).expect(200);

    expect(updateResponse.body).toEqual({
      data: {
        id: templateId,
        name: updatePayload.name,
        method: updatePayload.method,
        html: updatePayload.html,
        pdf: updatePayload.pdf,
        jsonMap: updatePayload.jsonMap,
        options: updatePayload.options,
      },
    });

    // Delete.
    const deleteResponse = await ctx.app.request().delete(`/templates/${templateId}`).set('token', token).expect(200);
    expect(deleteResponse.body).toEqual({ data: {} });

    // Verify deletion.
    const getDeletedResponse = await ctx.app.request().get(`/templates/${templateId}`).set('token', token).expect(200);
    expect(getDeletedResponse.body).toEqual({ data: {} });
  });
});
