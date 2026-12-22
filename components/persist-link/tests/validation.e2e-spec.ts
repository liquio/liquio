// Import.
import crypto from 'node:crypto';

import { TestApp, config } from './test_app';
import LinkGenerator from '../src/lib/link_generator';
import { StubServer } from './stub_server';

describe('Request validation', () => {
  const ctx = TestApp.use();
  const token = 'persist-link-validation-token';
  const url = 'https://example.com';
  let stub: StubServer;
  let stubUrl = '';

  beforeAll(async () => {
    stub = new StubServer((req, res) => {
      if (req.method === 'POST' && req.url === '/v2.0/tokens') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(
          JSON.stringify({
            access: {
              token: { id: 'token', tenant: { id: 'tenant1' } },
              serviceCatalog: [{ endpoints: [{ publicURL: `${stubUrl}/v1/AUTH_tenant1` }] }],
            },
          }),
        );
      }
      res.writeHead(200, { 'Content-Type': 'application/pdf' });
      res.end('%PDF-fake');
    });
    stubUrl = await stub.start();
  });

  afterAll(async () => {
    await stub.stop();
  });

  beforeEach(async () => {
    config.auth.tokens = [token];
    config.link_generator.secretKey = '12345678901234567890123456789012';
    config.link_generator.cryptIv = '1234567890123456';
    config.link_providers.filestorage = { serversList: [{ name: 'fs1', apiHost: stubUrl, token: 'downstream-token', containerId: 'c1' }] };
    config.link_providers.external = { register: { url: 'http://127.0.0.1:1' } };
    config.link_providers.openStack = {
      serversList: [
        {
          name: 'os1',
          server: 'http://127.0.0.1',
          port: Number(new URL(stubUrl).port),
          allowInsecure: true,
          tenantName: 'tenant',
          admin: { login: 'admin', password: 'fake-admin' },
          user: { login: 'user', password: 'fake-user' },
        },
      ],
    };
    await ctx.setup();
  });

  const post = (body: object) => ctx.app.request().post('/link').set('token', token).send(body);
  const simple = { type: 'simple', options: { url, redirect: true } };
  const longHash = 'a'.repeat(256);

  it.each([`/${longHash}`, `/link/${longHash}`, `/${longHash}/template`, '/a%0Ab'])('rejects the hash in GET %s', async (path) => {
    const response = await ctx.app.request().get(path).expect(400);

    expect(response.body).toEqual({ error: { message: 'Wrong URL.' }, details: [{ path: 'hash', message: 'Wrong URL.' }] });
  });

  it.each(['/abc?source_format=a.b', '/link/abc?target_format=..%2Fx'])('rejects the format in GET %s', async (path) => {
    const response = await ctx.app.request().get(path).expect(400);

    expect(response.body.details).toHaveLength(1);
  });

  it.each([
    ['get', '/templates/abc'],
    ['put', '/templates/0'],
    ['delete', '/templates/2147483648'],
    ['post', '/templates'],
  ] as const)('rejects invalid input in %s %s after authentication', async (method, path) => {
    await ctx.app.request()[method](path).expect(401);

    const response = await ctx.app.request()[method](path).set('token', token).expect(400);
    expect(response.body.details.length).toBeGreaterThan(0);
  });

  it('answers 401 before validating a new link', async () => {
    await ctx.app.request().post('/link').send({ type: 'unknown' }).expect(401);
  });

  it('rejects POST /link without a body', async () => {
    const response = await ctx.app.request().post('/link').set('token', token).expect(400);

    expect(response.body.error.message).toBe('Provider not found for this type.');
  });

  it.each([
    [{ type: ['filestorage'], options: { serverName: 'fs1', fileId: '../x' } }, 'type'],
    [{ type: 'openStack', options: { serverName: 'os1', fileName: '../other/file' } }, 'options'],
    [{ type: 'openStack', options: { serverName: 'os1', fileName: ' ' } }, 'options'],
    [{ ...simple, definedHash: 'a'.repeat(31) }, 'definedHash'],
  ])('rejects POST /link %p', async (body, path) => {
    const response = await post(body).expect(400);

    expect(response.body.details).toEqual([{ path, message: expect.any(String) }]);
  });

  it('keeps the fallbacks for unrecognised flags', async () => {
    const definedHash = crypto.randomBytes(16).toString('hex');
    await post({ ...simple, definedHash }).expect(200);

    await ctx.app.request().get(`/${definedHash}?response_type=abc&convert=1`).expect(302);
    await ctx.app.request().get(`/${definedHash}?show_in_browser=true&show_in_browser=true`).expect(302);
  });

  it.each(['abcde', 'old key with spaces'])('opens an already issued link with the key %p', async (definedHash) => {
    const generator = new LinkGenerator(config.link_generator);
    await generator.generateLinkByData({ ...simple, definedHash });

    await ctx.app
      .request()
      .get(`/${encodeURIComponent(definedHash)}`)
      .expect(302)
      .expect('Location', url);
  });

  it.each([
    ['filestorage', { serverName: 'fs1', fileId: 'not-a-uuid' }, '/files/not-a-uuid'],
    ['openStack', { serverName: 'os1', fileName: 'a/../report.pdf' }, 'report.pdf'],
  ])('opens an already issued %s link that new rules refuse', async (type, options, upstreamPath) => {
    const definedHash = crypto.randomBytes(16).toString('hex');
    await new LinkGenerator(config.link_generator).generateLinkByData({ type, options, definedHash });
    stub.requests = [];

    await ctx.app.request().get(`/${definedHash}`).expect(200);
    expect(stub.requests.some((r) => r.method === 'GET' && r.url?.endsWith(upstreamPath))).toBe(true);
  });
});
