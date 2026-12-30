import type { Response as SupertestResponse } from 'supertest';

import { TestApp, TASK_URL } from './test-app';

describe('Main proxy', () => {
  const ctx = TestApp.use({
    override: {
      discovery: { customApis: [], mainProxy: TASK_URL, mainProxyAllowPaths: 'default', mainProxyDenyPaths: ['/blocked-by-config'] },
    },
  });

  it('proxies an allowed path to task and returns its response', async () => {
    ctx.app
      .nock(TASK_URL)
      .get('/navigation-tree')
      .reply(200, { data: [{ id: 1 }] });

    await ctx.app
      .request()
      .get('/navigation-tree')
      .expect(200)
      .expect((response: SupertestResponse) => {
        expect(response.body).toEqual({ data: [{ id: 1 }] });
      });
  });

  it('forwards the query string, a JSON body and the trace headers', async () => {
    ctx.app
      .nock(TASK_URL)
      .post('/tasks', { workflowTemplateId: 7 })
      .query({ draft: 'true' })
      .matchHeader('x-trace-id', /.+/)
      .matchHeader('x-trace-service', /.+/)
      .reply(201, { data: { id: 'test-task' } });

    await ctx.app
      .request()
      .post('/tasks?draft=true')
      .send({ workflowTemplateId: 7 })
      .expect(201)
      .expect((response: SupertestResponse) => {
        expect(response.body).toEqual({ data: { id: 'test-task' } });
      });
  });

  it('drops client supplied User-Data and Allow-Tokens headers', async () => {
    let received: Record<string, unknown> = {};
    ctx.app
      .nock(TASK_URL)
      .get('/navigation-tree')
      .reply(200, (request: Request) => {
        received = Object.fromEntries(request.headers);
        return { data: [] };
      });

    await ctx.app.request().get('/navigation-tree').set('User-Data', 'ZmFrZQ==').set('allow-tokens', 'ZmFrZQ==').set('X-Custom', 'kept').expect(200);

    expect(received).not.toHaveProperty('user-data');
    expect(received).not.toHaveProperty('allow-tokens');
    expect(received['x-custom']).toBe('kept');
  });

  it('answers 404 without reaching task for an internal path', async () => {
    await ctx.app
      .request()
      .get('/external_services/anything')
      .expect(404)
      .expect((response: SupertestResponse) => {
        expect(response.body).toEqual({ error: { message: 'Not found' } });
      });
  });

  it('answers 404 without reaching task for an internal route called with a Bearer token', async () => {
    await ctx.app
      .request()
      .get('/unit-access')
      .set('Authorization', 'Bearer test-token')
      .expect(404)
      .expect((response: SupertestResponse) => {
        expect(response.body).toEqual({ error: { message: 'Not found' } });
      });
  });

  it('answers 404 for a path outside of the allow-list', async () => {
    await ctx.app.request().get('/some/unknown/path').expect(404);
  });

  it('answers 404 for a path denied by config', async () => {
    await ctx.app.request().get('/blocked-by-config').expect(404);
  });

  it('answers 404 for an allowed path with a method the front does not use', async () => {
    await ctx.app.request().delete('/navigation-tree').expect(404);
  });

  it('lets OPTIONS through for an allowed path (CORS preflight)', async () => {
    await ctx.app
      .request()
      .options('/navigation-tree')
      .set('Origin', 'http://front.test')
      .set('Access-Control-Request-Method', 'GET')
      .expect(204)
      .expect((response: SupertestResponse) => {
        expect(response.headers['access-control-allow-methods']).toContain('GET');
      });
  });

  it('relays task errors unchanged', async () => {
    ctx.app
      .nock(TASK_URL)
      .get('/navigation-tree')
      .reply(403, { error: { message: 'Forbidden' } });

    await ctx.app.request().get('/navigation-tree').expect(403);
  });

  it('answers 500 "Proxy error" when the request to task fails', async () => {
    ctx.app.nock(TASK_URL).get('/navigation-tree').replyWithError('boom');

    await ctx.app
      .request()
      .get('/navigation-tree')
      .expect(500)
      .expect((response: SupertestResponse) => {
        expect(response.body).toEqual({ error: { message: 'Proxy error' } });
      });
  });
});
