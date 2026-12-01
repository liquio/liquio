import express from 'express';
import supertest = require('supertest');
import type { Response as SupertestResponse } from 'supertest';
import bodyParser from 'body-parser';

import AuthController from '../src/controllers/auth';
import MessageController from '../src/controllers/message';
import HttpRequest from '../src/lib/http_request';
import { TestApp, NOTIFIER_URL } from './test-app';

describe('Body parser', () => {
  let app: TestApp;

  beforeAll(async () => {
    await TestApp.beforeAll();
    TestApp.config.server.maxBodySize = '1kb';
    app = await TestApp.setup();
  });

  afterAll(async () => {
    await app?.destroy();
    await TestApp.afterAll();
  });

  beforeEach(async () => {
    await TestApp.beforeEach();
  });

  afterEach(async () => {
    await TestApp.afterEach();
  });

  const expectSafeError = (response: SupertestResponse) => {
    expect(response.body).toHaveProperty('error');
    expect(response.body).toHaveProperty('traceId');
    expect(typeof response.body.error.message).toBe('string');
    expect(JSON.stringify(response.body)).not.toMatch(/node_modules|\n\s+at |"stack"/);
  };

  describe('router parser (server.maxBodySize)', () => {
    it('accepts a JSON body within the limit', async () => {
      await app.request().get('/test/ping').send({ a: 1 }).expect(200);
    });

    it('answers 400 with a safe error for malformed JSON', async () => {
      await app.request().get('/test/ping').set('Content-Type', 'application/json').send('{"broken":').expect(400).expect(expectSafeError);
    });

    it('answers 413 for a body over the limit', async () => {
      await app
        .request()
        .get('/test/ping')
        .send({ data: 'x'.repeat(2048) })
        .expect(413)
        .expect(expectSafeError);
    });

    it('answers 415 for an unsupported charset', async () => {
      await app.request().get('/test/ping').set('Content-Type', 'application/json; charset=ascii').send('{}').expect(415).expect(expectSafeError);
    });

    it('ignores a body with a non-JSON content type', async () => {
      await app.request().get('/test/ping').set('Content-Type', 'text/plain').send('hello').expect(200);
    });
  });

  describe('auth controller parser', () => {
    it('answers 413 for a body over the default limit', async () => {
      const { jwt } = app.generateUserToken();

      await app
        .request()
        .post('/local/change_password')
        .set('token', jwt)
        .send({ data: 'x'.repeat(200 * 1024) })
        .expect(413)
        .expect(expectSafeError);
    });

    it('answers 415 for an unsupported charset', async () => {
      const { jwt } = app.generateUserToken();

      await app
        .request()
        .post('/local/change_password')
        .set('token', jwt)
        .set('Content-Type', 'application/json; charset=ascii')
        .send('{}')
        .expect(415)
        .expect(expectSafeError);
    });

    it('POST /local/change_password does not crash without a parsed body', async () => {
      const { jwt, payload } = app.generateUserToken();
      app.mockUserInfo(payload.authTokens.accessToken);
      app.nockId.post('/authorise/local/change_password').reply(200, { success: true });

      await app.request().post('/local/change_password').set('token', jwt).set('Content-Type', 'text/plain').send('not json').expect(200);
    });

    it('POST /totp/disable does not crash without a body', async () => {
      const { jwt, payload } = app.generateUserToken();
      app.mockUserInfo(payload.authTokens.accessToken);
      app.nockId.post('/totp/disable').query(true).reply(200, { success: true });

      await app.request().post('/totp/disable').set('token', jwt).expect(200);
    });

    it('POST /totp/enable does not crash without a body', async () => {
      const { jwt, payload } = app.generateUserToken();
      app.mockUserInfo(payload.authTokens.accessToken);
      app.nockId.post('/totp/enable').query(true).reply(200, { success: true });

      await app.request().post('/totp/enable').set('token', jwt).expect(200);
    });

    it('DELETE /user does not crash without a body', async () => {
      const { jwt, payload } = app.generateUserToken();
      app.mockUserInfo(payload.authTokens.accessToken);

      await app.request().delete('/user').set('token', jwt).expect(400);
    });
  });

  describe('message controller parser', () => {
    const messagesRequest = () => {
      const auth = new AuthController();
      const messages = new MessageController();
      const messagesApp = express();
      messagesApp.put('/messages/read', bodyParser.json(), auth.getAuthMiddleware(), messages.setMessageStateIsRead.bind(messages));
      messagesApp.put('/messages/:id/decrypt', bodyParser.json(), auth.getAuthMiddleware(), messages.decrypt.bind(messages));
      return supertest(messagesApp);
    };

    it('PUT /messages/read does not crash without a body', async () => {
      const { jwt, payload } = app.generateUserToken();
      app.mockUserInfo(payload.authTokens.accessToken);
      app.nock(NOTIFIER_URL).put('/message/is_read').query(true).reply(200, { updated: 0 });

      await messagesRequest().put('/messages/read').set('token', jwt).expect(200);
    });

    it('PUT /messages/:id/decrypt does not crash without a body', async () => {
      const { jwt, payload } = app.generateUserToken();
      app.mockUserInfo(payload.authTokens.accessToken);
      app.nock(NOTIFIER_URL).put('/message/9/decrypt').query(true).reply(200, { data: {} });

      await messagesRequest().put('/messages/9/decrypt').set('token', jwt).expect(200);
    });
  });
});

describe('HttpRequest body parsers', () => {
  const buildApp = () => {
    const app = express();
    HttpRequest.parseBodyJson(app, '1kb');
    HttpRequest.parseBodyUrlencoded(app);
    app.post('/echo', (req, res) => res.json({ body: req.body ?? null }));
    app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      res.status(err.status || 500).json({ message: err.message, expose: err.expose });
    });
    return app;
  };

  it('parses JSON into req.body', async () => {
    const response = await supertest(buildApp()).post('/echo').send({ a: 1 }).expect(200);
    expect(response.body.body).toEqual({ a: 1 });
  });

  it('answers 400 for malformed JSON with an exposed error', async () => {
    const response = await supertest(buildApp()).post('/echo').set('Content-Type', 'application/json').send('{"broken":').expect(400);
    expect(response.body.expose).toBe(true);
  });

  it('answers 413 for a JSON body over the limit', async () => {
    await supertest(buildApp())
      .post('/echo')
      .send({ data: 'x'.repeat(2048) })
      .expect(413);
  });

  it('answers 415 for an unsupported charset', async () => {
    await supertest(buildApp()).post('/echo').set('Content-Type', 'application/json; charset=ascii').send('{}').expect(415);
  });

  it('parses urlencoded bodies without nesting keys (extended: false)', async () => {
    const response = await supertest(buildApp()).post('/echo').type('form').send('a[b]=1&c=2').expect(200);
    expect(response.body.body).toEqual({ 'a[b]': '1', c: '2' });
  });

  it('leaves no usable parsed body for a non-matching content type', async () => {
    const response = await supertest(buildApp()).post('/echo').set('Content-Type', 'text/plain').send('hello').expect(200);
    expect(Object.keys(response.body.body ?? {})).toEqual([]);
  });

  it('exposes JSON and urlencoded parser factories', () => {
    expect(typeof HttpRequest.getJsonBodyParser()).toBe('function');
    expect(typeof HttpRequest.getUrlencodedBodyParser()).toBe('function');
  });
});
