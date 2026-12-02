import type { Response as SupertestResponse } from 'supertest';

import { TestApp } from './test-app';

describe('Ping Controller', () => {
  const ctx = TestApp.use();

  describe('GET /test/ping', () => {
    it('should return pong', async () => {
      await ctx.app
        .request()
        .get('/test/ping')
        .set('x-monitoring-token', TestApp.MONITORING_TOKEN)
        .expect(200)
        .expect((response: SupertestResponse) => {
          expect(response.body.data).toHaveProperty('message', 'pong');
          expect(response.body.data).toHaveProperty('processPid');
          expect(typeof response.body.data.processPid).toBe('number');
        });
    });
  });

  describe('GET /test/ping without token', () => {
    it('should return 403', async () => {
      await ctx.app.request().get('/test/ping').expect(403);
      await ctx.app.request().get('/test/ping').set('x-monitoring-token', 'wrong').expect(403);
    });
  });

  describe('GET /healthz', () => {
    it('should return ok when the database check passes', async () => {
      await ctx.app
        .request()
        .get('/healthz')
        .expect(200)
        .expect((response: SupertestResponse) => {
          expect(response.body.data).toHaveProperty('status', 'ok');
        });
    });
  });
});
