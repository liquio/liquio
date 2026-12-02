import type { Response as SupertestResponse } from 'supertest';

import { TestApp } from './test-app';

describe('Lists Controller', () => {
  const ctx = TestApp.use();

  beforeEach(async () => {
    await TestApp.beforeEach();
  });

  describe('GET /eventsAndTransports', () => {
    it('round-trips through the real database and returns an empty list on a fresh schema', async () => {
      await ctx.app
        .request()
        .get('/eventsAndTransports')
        .expect(200)
        .expect((response: SupertestResponse) => {
          expect(Array.isArray(response.body)).toBe(true);
          expect(response.body).toHaveLength(0);
        });
    });
  });
});
