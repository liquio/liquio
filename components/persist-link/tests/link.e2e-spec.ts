// Import.
import crypto from 'node:crypto';

import { TestApp, config } from './test_app';

describe('LinkController', () => {
  const ctx = TestApp.use();
  const token = 'persist-link-link-token';

  beforeEach(async () => {
    config.auth.tokens = [token];
    config.link_generator.secretKey = '12345678901234567890123456789012';
    config.link_generator.cryptIv = '1234567890123456';
  });

  it('should reject /link create without token', async () => {
    await ctx.setup();

    const response = await ctx.app.request().post('/link').send({}).expect(401);
    expect(response.body).toEqual({
      error: {
        message: 'Incorrect basic auth token.',
      },
    });
  });

  it('should reject /link create when provider type is unknown', async () => {
    await ctx.setup();

    const response = await ctx.app
      .request()
      .post('/link')
      .set('token', token)
      .send({
        type: 'unknown_provider',
        options: {
          url: 'https://example.com',
        },
        small: true,
        definedHash: 'unknown-provider-hash-0123456789ab',
      })
      .expect(400);

    expect(response.body).toEqual({
      error: {
        message: 'Provider not found for this type.',
      },
      details: [{ path: 'type', message: 'Provider not found for this type.' }],
    });
  });

  it('should reject /link create when provider options are invalid', async () => {
    await ctx.setup();

    const response = await ctx.app
      .request()
      .post('/link')
      .set('token', token)
      .send({
        type: 'simple',
        options: {
          notUrl: 'wrong-shape',
        },
        small: true,
        definedHash: 'invalid-options-hash-0123456789abc',
      })
      .expect(400);

    expect(response.body).toEqual({
      error: {
        message: 'Invalid provider options.',
      },
    });
  });

  it('should create and open simple redirect link via /link/:hash and /:hash', async () => {
    await ctx.setup();

    const definedHash = `simple-redirect-${crypto.randomBytes(16).toString('hex')}`;
    const targetUrl = 'https://example.com';

    const createResponse = await ctx.app
      .request()
      .post('/link')
      .set('token', token)
      .send({
        type: 'simple',
        options: {
          url: targetUrl,
          redirect: true,
          method: 'GET',
        },
        small: true,
        definedHash,
      })
      .expect(200);

    expect(createResponse.body).toEqual({
      data: `${config.link_generator.linksPrefix}${definedHash}`,
    });

    await ctx.app.request().get(`/link/${definedHash}`).expect(302).expect('Location', targetUrl);
    await ctx.app.request().get(`/${definedHash}`).expect(302).expect('Location', targetUrl);
  });

  it('should open a link created without small or with small false', async () => {
    await ctx.setup();

    const targetUrl = 'https://example.com/opened';
    for (const extra of [{}, { small: false }]) {
      const created = await ctx.app
        .request()
        .post('/link')
        .set('token', token)
        .send({ type: 'simple', options: { url: targetUrl, redirect: true }, ...extra })
        .expect(200);

      const link: string = created.body.data;
      expect(link.startsWith(config.link_generator.linksPrefix)).toBe(true);
      const hash = link.split('/').pop();
      await ctx.app.request().get(`/link/${hash}`).expect(302).expect('Location', targetUrl);
    }
  });

  it('should answer an error for an unknown hash', async () => {
    await ctx.setup();

    const response = await ctx.app.request().get('/link/unknown-hash-value').expect(404);
    expect(JSON.stringify(response.body)).toContain('Wrong URL.');
  });

  it('should reject simple link create with a non-http(s) url', async () => {
    await ctx.setup();

    for (const url of ['file:///etc/passwd', 'ftp://example.com/x', 'not a url']) {
      await ctx.app.request().post('/link').set('token', token).send({ type: 'simple', options: { url }, small: true }).expect(400);
    }
  });

  it('should redirect a simple link without redirect flag and never fetch the url', async () => {
    await ctx.setup();

    const definedHash = `simple-noredirect-${crypto.randomBytes(16).toString('hex')}`;
    const targetUrl = 'http://127.0.0.1:1/';

    await ctx.app
      .request()
      .post('/link')
      .set('token', token)
      .send({ type: 'simple', options: { url: targetUrl, method: 'POST' }, small: true, definedHash })
      .expect(200);

    await ctx.app.request().get(`/${definedHash}`).expect(302).expect('Location', targetUrl);
  });

  it('should reject duplicated definedHash on /link create', async () => {
    await ctx.setup();

    const definedHash = `duplicate-hash-${crypto.randomBytes(16).toString('hex')}`;

    await ctx.app
      .request()
      .post('/link')
      .set('token', token)
      .send({
        type: 'simple',
        options: {
          url: 'https://example.com',
          redirect: true,
        },
        small: true,
        definedHash,
      })
      .expect(200);

    const duplicateResponse = await ctx.app
      .request()
      .post('/link')
      .set('token', token)
      .send({
        type: 'simple',
        options: {
          url: 'https://example.com/second',
          redirect: true,
        },
        small: true,
        definedHash,
      })
      .expect(400);

    expect(duplicateResponse.body).toEqual({
      error: {
        message: 'Already exists.',
      },
    });
  });

  it('should return provider error for /:hash/template with simple provider', async () => {
    await ctx.setup();

    const definedHash = `template-error-${crypto.randomBytes(16).toString('hex')}`;

    await ctx.app
      .request()
      .post('/link')
      .set('token', token)
      .send({
        type: 'simple',
        options: {
          url: 'https://example.com',
          redirect: true,
        },
        small: true,
        definedHash,
      })
      .expect(200);

    const response = await ctx.app.request().get(`/${definedHash}/template`).expect(500);
    expect(response.body).toEqual({
      error: {
        message: 'Provider error.',
      },
    });
  });
});
