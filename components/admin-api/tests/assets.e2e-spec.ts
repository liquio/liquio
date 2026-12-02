import nock from 'nock';
import type { Response as SupertestResponse } from 'supertest';

import { TestApp, TASK_TOKEN } from './test-app';
import { AssetsBusiness } from '../src/businesses/assets';
import { getConfig } from '../src/lib/context';

describe('Assets Controller', () => {
  let assetsBusiness: AssetsBusiness;

  const ctx = TestApp.use({ adminUnits: false });

  beforeAll(async () => {
    assetsBusiness = new AssetsBusiness();
  });

  beforeEach(async () => {
    assetsBusiness.resetCache();
  });

  describe('GET /assets/to-units', () => {
    it('should fail without auth', async () => {
      await ctx.app.request().get('/assets/to-units').expect(401);
    });

    it('should return encrypted data for valid user_ids', async () => {
      const serverToken = getConfig().server.token;

      nock('http://eds-service:80').post('/encrypt').matchHeader('token', 'test-sign-token').once().reply(200, { data: 'mocked-encrypted-data' });

      await ctx.app
        .request()
        .get('/assets/to-units')
        .set('token', serverToken)
        .query({ user_ids: '61efddaa351d6219eee09043,61efddaa351d6219eee09044' })
        .expect(200)
        .expect((response: SupertestResponse) => {
          expect(response.body).toBeDefined();
        });
    });

    it('should handle sign service encrypt error', async () => {
      const serverToken = getConfig().server.token;

      // Mock sign service encrypt calls to return an error response (not network error)
      nock('http://eds-service:80').post('/encrypt').matchHeader('token', 'test-sign-token').once().reply(500, { error: 'Encryption failed' });

      await ctx.app
        .request()
        .get('/assets/to-units')
        .set('token', serverToken)
        .query({ user_ids: '61efddaa351d6219eee09043,61efddaa351d6219eee09044' })
        .expect(500)
        .expect((response: SupertestResponse) => {
          expect(response.body).toEqual({
            error: { message: 'Internal server error' },
            traceId: expect.any(String),
          });
        });
    });
  });

  describe('GET /assets/to-registers', () => {
    it('should fail without auth', async () => {
      await ctx.app.request().get('/assets/to-registers').expect(401);
    });

    it('should return encrypted data for valid user_ids', async () => {
      const serverToken = getConfig().server.token;

      // Mock register service getKeys call
      ctx.app
        .nock('http://register:8103')
        .get('/keys?limit=1000000')
        .matchHeader('token', 'Basic cmVnaXN0ZXI6T2FVaVo3MGt1SExq')
        .once()
        .reply(200, { data: [{ id: 1 }, { id: 2 }] });

      // Mock task service getUnitAccess call with proper data wrapper
      ctx.app
        .nock('http://task:3000')
        .get('/unit-access?type=register')
        .matchHeader('authorization', TASK_TOKEN)
        .matchHeader('x-trace-service', 'liquio-admin-api')
        .once()
        .reply(200, {
          data: [
            {
              unitId: '61efddaa351d6219eee09043',
              data: {
                keys: {
                  allowRead: [],
                  allowCreate: [],
                  allowDelete: [],
                  allowUpdate: [],
                },
              },
            },
          ],
        });

      // Mock sign service encrypt calls (with port)
      ctx.app
        .nock('http://eds-service:80')
        .post('/encrypt')
        .matchHeader('token', 'test-sign-token')
        .once()
        .reply(200, { data: 'mocked-encrypted-data' });

      const response = await ctx.app
        .request()
        .get('/assets/to-registers')
        .set('token', serverToken)
        .query({ user_ids: '61efddaa351d6219eee09043,61efddaa351d6219eee09044' });

      expect(response.status).toBe(200);
      expect(response.body).toBeDefined();
    });

    it('should handle sign service encrypt error', async () => {
      const serverToken = getConfig().server.token;

      // Mock register service getKeys call
      ctx.app
        .nock('http://register:8103')
        .get('/keys?limit=1000000')
        .matchHeader('token', 'Basic cmVnaXN0ZXI6T2FVaVo3MGt1SExq')
        .once()
        .reply(200, { data: [{ id: 1 }, { id: 2 }] });

      // Mock task service getUnitAccess call with proper data wrapper
      ctx.app
        .nock('http://task:3000')
        .get('/unit-access?type=register')
        .matchHeader('authorization', TASK_TOKEN)
        .matchHeader('x-trace-service', 'liquio-admin-api')
        .once()
        .reply(200, {
          data: [
            {
              unitId: '61efddaa351d6219eee09043',
              data: {
                keys: {
                  allowRead: [],
                  allowCreate: [],
                  allowDelete: [],
                  allowUpdate: [],
                },
              },
            },
          ],
        });

      // Mock sign service encrypt calls to return an error response (not network error)
      ctx.app.nock('http://eds-service:80').post('/encrypt').matchHeader('token', 'test-sign-token').reply(500, { error: 'Encryption failed' });

      const response = await ctx.app
        .request()
        .get('/assets/to-registers')
        .set('token', serverToken)
        .query({ user_ids: '61efddaa351d6219eee09043,61efddaa351d6219eee09044' });

      expect(response.status).toBe(500);
    });
  });
});
