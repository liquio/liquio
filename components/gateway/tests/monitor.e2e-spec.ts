import type { Response as SupertestResponse } from 'supertest';

import { TestApp } from './test-app';

describe('Monitor Controller', () => {
  const ctx = TestApp.use();

  describe('GET /monitors/system without token', () => {
    it('should return 403', async () => {
      await ctx.app.request().get('/monitors/system').expect(403);
    });
  });

  describe('GET /monitors/system', () => {
    it('should return system info', async () => {
      await ctx.app
        .request()
        .get('/monitors/system')
        .set('x-monitoring-token', TestApp.MONITORING_TOKEN)
        .expect(200)
        .expect((response: SupertestResponse) => {
          expect(response.body.data).toHaveProperty('hostname');
          expect(response.body.data).toHaveProperty('osType');
          expect(response.body.data).toHaveProperty('osPlatform');
          expect(response.body.data).toHaveProperty('arch');
          expect(response.body.data).toHaveProperty('uptimeSec');
          expect(response.body.data).toHaveProperty('loadAvg');
          expect(response.body.data).toHaveProperty('totalMemGb');
          expect(response.body.data).toHaveProperty('freeMemGb');
          expect(response.body.data).toHaveProperty('cpus');
        });
    });
  });
});
