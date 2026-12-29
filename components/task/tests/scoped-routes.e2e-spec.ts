import { TestApp } from './test-app';
import { getConfig } from '../src/lib/context';

const ctx = TestApp.use({ fixtures: false });

describe('Scoped routes for Basic users', () => {
  const USER = 'unruled';
  const BASIC = `Basic ${Buffer.from(`${USER}:made-up`).toString('base64')}`;
  const UNKNOWN_BASIC = `Basic ${Buffer.from('unknown:made-up').toString('base64')}`;

  let shipped: any;

  const requestToken = (authorization = BASIC) => ctx.app.request().post('/auth/bearer').set('Authorization', authorization);
  const setRules = (protectedRoutes: object[]) => (getConfig().basic_auth.protectedRoutes = protectedRoutes);

  beforeAll(() => {
    const basicAuth = getConfig().basic_auth;
    shipped = { ...basicAuth };
    basicAuth.tokens = [...basicAuth.tokens, BASIC];
  });

  afterEach(() => {
    const basicAuth = getConfig().basic_auth;
    basicAuth.scopedRoutes = shipped.scopedRoutes;
    basicAuth.protectedRoutes = shipped.protectedRoutes;
  });

  afterAll(() => {
    getConfig().basic_auth.tokens = shipped.tokens;
  });

  it('issues a token to a Basic user without any rule', async () => {
    const response = await requestToken().expect(200);

    expect(response.body.data.access_token).toEqual(expect.any(String));
  });

  it('gives the token no more rights than its user', async () => {
    const issued = await requestToken().expect(200);

    const response = await ctx.app.request().get('/unit-access').set('Authorization', `Bearer ${issued.body.data.access_token}`).expect(403);

    expect(response.body.error.message).toBe('Protected route. Not allowed for this user.');
  });

  it('issues a token when the configured rules do not mention the route', async () => {
    setRules([{ route: '/unit-access', method: 'GET', basicAuthUsers: ['admin-api'] }]);

    await requestToken().expect(200);
  });

  it('applies a rule configured for the token route', async () => {
    setRules([{ route: '/auth/bearer', method: 'POST', basicAuthUsers: ['somebody-else'] }]);
    const denied = await requestToken().expect(403);
    expect(denied.body.error.message).toBe('Protected route. Not allowed for this user.');

    setRules([{ route: '/auth/bearer', method: 'POST', basicAuthUsers: [USER] }]);
    await requestToken().expect(200);
  });

  it.each([
    ['unknown Basic credentials', UNKNOWN_BASIC],
    ['no credentials', ''],
    ['a Bearer token', 'Bearer made-up'],
  ])('rejects a token request with %s', async (_name, authorization) => {
    await requestToken(authorization).expect(401);
  });

  it('accepts Basic only: a valid service token does not get a new token', async () => {
    const issued = await requestToken().expect(200);

    const response = await requestToken(`Bearer ${issued.body.data.access_token}`).expect(401);

    expect(response.body.error.message).toBe('Basic auth required.');
  });

  it('denies a service route that has no rule', async () => {
    const response = await ctx.app.request().get('/units/123456').set('Authorization', BASIC).expect(403);

    expect(response.body.error.message).toBe('Protected route. Must define access rule in config.');
  });

  it('does not limit a service route by rules when scoping is off', async () => {
    getConfig().basic_auth.scopedRoutes = false;

    await ctx.app.request().get('/units/123456').set('Authorization', BASIC).expect(404);
  });
});
