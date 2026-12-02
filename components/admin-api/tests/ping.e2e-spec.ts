import type { Response as SupertestResponse } from 'supertest';

import { TestApp, TASK_TOKEN } from './test-app';

const TEST_USER_ID = '61efddaa351d6219eee09043';

describe('Ping Controller', () => {
  const ctx = TestApp.use({ adminUnits: false });

  describe('GET /test/ping', () => {
    it('should return only pong without health check', async () => {
      await ctx.app
        .request()
        .get('/test/ping')
        .expect(200)
        .expect((response: SupertestResponse) => {
          expect(response.body.data).toEqual({ message: 'pong' });
        });
    });

    it('should ignore health_check without auth and not reveal internal status', async () => {
      await ctx.app
        .request()
        .get('/test/ping?health_check=true')
        .expect(200)
        .expect((response: SupertestResponse) => {
          expect(response.body.data).toEqual({ message: 'pong' });
        });
    });
  });

  describe('GET /test/ping_with_auth', () => {
    const mockAuth = (payload: { authTokens: { accessToken: string } }) => {
      ctx.app
        .nock('http://id-api:8100')
        .get('/user/info')
        .query({ access_token: payload.authTokens.accessToken })
        .once()
        .reply(200, { userId: TEST_USER_ID, role: 'admin', services: { eds: { data: { pem: 'PEM' } } } });
    };

    it('should require authentication', async () => {
      await ctx.app.request().get('/test/ping_with_auth?health_check=true').expect(401);
    });

    it('should return pong and processPid for an admin', async () => {
      const { jwt, payload } = ctx.app.generateUserToken(TEST_USER_ID);
      mockAuth(payload);

      await ctx.app
        .request()
        .get('/test/ping_with_auth')
        .set('token', jwt)
        .expect(200)
        .expect((response: SupertestResponse) => {
          expect(response.body.data).toHaveProperty('message', 'pong');
          expect(typeof response.body.data.processPid).toBe('number');
        });
    });

    it('should return dependency flags for an admin when health_check is requested', async () => {
      const { jwt, payload } = ctx.app.generateUserToken(TEST_USER_ID);
      mockAuth(payload);

      await ctx.app
        .request()
        .get('/test/ping_with_auth?health_check=true')
        .set('token', jwt)
        .expect(200)
        .expect((response: SupertestResponse) => {
          expect(response.body.data).toHaveProperty('message', 'pong');
          expect(response.body.data).toHaveProperty('authServiceResponse');
          expect(response.body.data).toHaveProperty('registerServiceResponse');
          expect(response.body.data).toHaveProperty('taskServiceResponse');
          expect(response.body.data).toHaveProperty('notifyServiceResponse');
        });
    });

    it('should report the register as healthy when it answers pong with matching headers', async () => {
      const { jwt, payload } = ctx.app.generateUserToken(TEST_USER_ID);
      mockAuth(payload);
      ctx.app
        .nock('http://register:8103')
        .get('/test/ping_with_auth')
        .optionally()
        .reply(200, { data: { message: 'pong' } }, { version: '99.0.0', customer: 'liquio', environment: 'dev' });

      await ctx.app
        .request()
        .get('/test/ping_with_auth?health_check=true')
        .set('token', jwt)
        .expect(200)
        .expect((response: SupertestResponse) => {
          expect(response.body.data).toMatchObject({ registerServiceResponse: true });
        });
    });
  });
  describe('GET /test/ping/services', () => {
    it('should require authentication', async () => {
      await ctx.app.request().get('/test/ping/services').expect(401);
    });

    it('should return the services statuses for an admin', async () => {
      const { jwt, payload } = ctx.app.generateUserToken(TEST_USER_ID);
      ctx.app
        .nock('http://id-api:8100')
        .get('/user/info')
        .query({ access_token: payload.authTokens.accessToken })
        .once()
        .reply(200, { userId: TEST_USER_ID, role: 'admin', services: { eds: { data: { pem: 'PEM' } } } });
      ctx.app
        .nock('http://task:3000')
        .get('/test/ping/services')
        .query(true)
        .matchHeader('authorization', TASK_TOKEN)
        .reply(200, { data: { services: 'ok' } });

      await ctx.app.request().get('/test/ping/services').set('token', jwt).expect(200);
    });
  });
});
