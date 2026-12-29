import http from 'node:http';
import { AddressInfo } from 'node:net';

import express from 'express';
import nock from 'nock';
import supertest from 'supertest';

import { TASK_FIXTURES, DOCUMENT_FIXTURES, WORKFLOW_FIXTURES } from './fixtures';
import { expectAuthRequired } from './helpers/auth_guard';
import { TestApp } from './test-app';
import { allowBasicUser } from './helpers/scoping';
import { HttpRequest } from '../src/lib/http_request';
import { getConfig, getLog, getModels } from '../src/lib/context';
import { routes } from '../src/services/router/routes';

const ctx = TestApp.use();

describe('CustomInterface Controller', () => {
  const TEST_USER_ID = '61efddaa351d6219eee0904b';

  const mockUserAuth = (payload) => {
    ctx.app.nockId
      .get('/user/info')
      .query({ access_token: payload.authTokens.accessToken })
      .once()
      .reply(200, { userId: TEST_USER_ID, role: 'individual', services: {} });
  };

  describe('GET /custom-interfaces', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/custom-interfaces');
    });

    it('returns a list of custom interfaces for an authenticated user', async () => {
      const { jwt, payload } = ctx.app.generateUserToken(TEST_USER_ID);
      mockUserAuth(payload);

      await ctx.app
        .request()
        .get('/custom-interfaces')
        .query({ route: 'test-route' })
        .set('token', jwt)
        .expect(200)
        .expect((response) => {
          expect(response.body).toHaveProperty('data');
        });
    });
  });
});

describe('Malformed JSON body', () => {
  const PARSER_TEXT = /Unexpected token|is not valid JSON/;
  const BODY_FRAGMENTS = /secret|oops|opsec|topsec|xxxxx|yyyyy/;

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    ['an unquoted value', '{"secret": oops'],
    ['a bare word', 'topsecretvalue'],
    ['a long body', `{"a":"${'x'.repeat(120)}","b": topsecretvalue,"c":"${'y'.repeat(120)}"}`],
  ])('answers and logs %s without any part of the body', async (_name, body) => {
    const output: unknown[] = [];
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      jest.spyOn(console, method).mockImplementation((...args) => void output.push(args));
    }
    for (const stream of [process.stdout, process.stderr]) {
      jest.spyOn(stream, 'write').mockImplementation((chunk) => !!output.push(String(chunk)));
    }
    const logs = (getLog() as any).getLogs() as unknown[][];
    const logsBefore = logs.length;

    const response = await ctx.app.request().post('/test/ping').set('Content-Type', 'application/json').send(body);
    const entries = logs.slice(logsBefore);
    jest.restoreAllMocks();

    expect(response.status).toBe(400);
    const { traceId } = response.body;
    expect(traceId).toEqual(expect.any(String));
    expect(response.body).toEqual({ error: { message: 'Invalid JSON body', code: 400 }, traceId });
    expect(response.headers['x-trace-id']).toBe(traceId);
    expect(response.text).not.toMatch(PARSER_TEXT);
    expect(response.text).not.toMatch(BODY_FRAGMENTS);

    expect(entries.filter(([type]) => type === 'http-response|unhandled-error')).toStrictEqual([
      ['http-response|unhandled-error', { message: 'Invalid JSON body', status: 400, traceId }, 'error'],
    ]);
    const logged = JSON.stringify([entries, output], (_key, value) =>
      value instanceof Error ? { ...value, message: value.message, stack: value.stack } : value,
    );
    expect(logged).not.toMatch(PARSER_TEXT);
    expect(logged).not.toMatch(BODY_FRAGMENTS);
  });
});

describe('Dictionary Controller', () => {
  describe('GET /dictionaries', () => {
    it('returns all dictionaries', async () => {
      await ctx.app
        .request()
        .get('/dictionaries')
        .expect(200)
        .expect((response) => {
          expect(response.body).toHaveProperty('data');
        });
    });
  });

  describe('GET /dictionaries/:name', () => {
    it('returns 404 for an unknown dictionary name', async () => {
      await ctx.app
        .request()
        .get('/dictionaries/does-not-exist')
        .expect(404)
        .expect((response) => {
          expect(response.body.error.message).toContain("doesn't exist");
        });
    });
  });
});

describe('Fixture entities over HTTP', () => {
  const PERFORMER_ID = 'test';
  const task = TASK_FIXTURES[0];
  const document = DOCUMENT_FIXTURES.find((item) => item.id === task.document_id);
  const workflow = WORKFLOW_FIXTURES.find((item) => item.id === task.workflow_id);

  const get = async (userId: string, path: string) => {
    const { jwt, payload } = ctx.app.generateUserToken(userId);
    ctx.app.nockId.get('/user/info').query({ access_token: payload.authTokens.accessToken }).once().reply(200, {
      userId,
      role: 'individual',
      services: {},
    });
    return ctx.app.request().get(path).set('token', jwt);
  };

  it.each([
    ['document', `/documents/${document?.id}`],
    ['workflow', `/workflows/${workflow?.id}`],
    ['workflow tasks', `/tasks?workflow_id=${workflow?.id}`],
  ])('performer reads %s', async (_name, path) => {
    const response = await get(PERFORMER_ID, path);
    expect(response.status).toBe(200);
  });
});

describe('HttpRequest', () => {
  const backCore = require('@liquio/back-core');

  let getTraceId: jest.SpyInstance;

  beforeEach(() => {
    // Reset all mocks before each test
    jest.clearAllMocks();
    getTraceId = jest.spyOn(backCore, 'getTraceId');
    (getTraceId as any).mockReturnValue('test-trace-id-123');

    // Clean all nock interceptors
    nock.cleanAll();
  });

  afterEach(() => {
    // Ensure all nock interceptors were used
    nock.isDone();
  });

  afterAll(() => {
    getTraceId.mockRestore();
    nock.cleanAll();
  });

  describe('Static Properties', () => {
    it('should expose HTTP methods', () => {
      expect(HttpRequest.Methods).toEqual({
        GET: 'GET',
        POST: 'POST',
        PUT: 'PUT',
        DELETE: 'DELETE',
      });
    });

    it('should expose content types', () => {
      expect(HttpRequest.ContentTypes).toEqual({
        CONTENT_TYPE_JSON: 'application/json',
        CONTENT_TYPE_FORM_URL_ENCODED: 'application/x-www-form-urlencoded',
      });
    });

    it('should expose accept types', () => {
      expect(HttpRequest.Accepts).toEqual({
        ACCEPT_JSON: 'application/json',
      });
    });
  });

  describe('send', () => {
    const baseUrl = 'https://api.example.com';
    const testEndpoint = '/test';
    const fullUrl = `${baseUrl}${testEndpoint}`;

    it('should send a GET request successfully', async () => {
      const mockResponse = { success: true, data: 'test data' };

      nock(baseUrl).get(testEndpoint).matchHeader('x-trace-id', 'test-trace-id-123').reply(200, mockResponse);

      const result = await HttpRequest.send({
        url: fullUrl,
        method: 'GET',
      });

      expect(result).toEqual(mockResponse);
      expect(getTraceId).toHaveBeenCalled();
    });

    it('should send a POST request with JSON body', async () => {
      const requestBody = { name: 'test', value: 123 };
      const mockResponse = { id: 1, status: 'created' };

      nock(baseUrl)
        .post(testEndpoint, requestBody)
        .matchHeader('x-trace-id', 'test-trace-id-123')
        .matchHeader('content-type', 'application/json')
        .reply(201, mockResponse);

      const result = await HttpRequest.send({
        url: fullUrl,
        method: 'POST',
        headers: {
          'content-type': 'application/json',
        },
        body: JSON.stringify(requestBody),
      });

      expect(result).toEqual(mockResponse);
    });

    it('should send a PUT request', async () => {
      const requestBody = { id: 1, name: 'updated' };
      const mockResponse = { success: true };

      nock(baseUrl).put(testEndpoint, JSON.stringify(requestBody)).matchHeader('x-trace-id', 'test-trace-id-123').reply(200, mockResponse);

      const result = await HttpRequest.send({
        url: fullUrl,
        method: 'PUT',
        body: JSON.stringify(requestBody),
      });

      expect(result).toEqual(mockResponse);
    });

    it('should send a DELETE request', async () => {
      const mockResponse = { deleted: true };

      nock(baseUrl).delete(testEndpoint).matchHeader('x-trace-id', 'test-trace-id-123').reply(200, mockResponse);

      const result = await HttpRequest.send({
        url: fullUrl,
        method: 'DELETE',
      });

      expect(result).toEqual(mockResponse);
    });

    it('should handle custom headers', async () => {
      const customHeaders = {
        Authorization: 'Bearer token123',
        'Custom-Header': 'custom-value',
      };
      const mockResponse = { authenticated: true };

      nock(baseUrl)
        .get(testEndpoint)
        .matchHeader('x-trace-id', 'test-trace-id-123')
        .matchHeader('Authorization', 'Bearer token123')
        .matchHeader('Custom-Header', 'custom-value')
        .reply(200, mockResponse);

      const result = await HttpRequest.send({
        url: fullUrl,
        method: 'GET',
        headers: customHeaders,
      });

      expect(result).toEqual(mockResponse);
    });

    it('should return full response when fullResponse is true', async () => {
      const mockResponse = { data: 'test' };

      nock(baseUrl).get(testEndpoint).matchHeader('x-trace-id', 'test-trace-id-123').reply(200, mockResponse, {
        'Content-Type': 'application/json',
        'X-Custom-Header': 'custom-value',
      });

      const result = await HttpRequest.send(
        {
          url: fullUrl,
          method: 'GET',
        },
        true,
      );

      expect(result).toHaveProperty('response');
      expect(result).toHaveProperty('body');
      expect(result.body).toEqual(mockResponse);
      expect(result.response.statusCode).toBe(200);
      expect(result.response.headers).toHaveProperty('content-type', 'application/json');
    });

    it('should handle non-JSON response bodies', async () => {
      const textResponse = 'plain text response';

      nock(baseUrl).get(testEndpoint).matchHeader('x-trace-id', 'test-trace-id-123').reply(200, textResponse);

      const result = await HttpRequest.send({
        url: fullUrl,
        method: 'GET',
      });

      expect(result).toBe(textResponse);
    });

    it('should handle request timeout', async () => {
      // Use a real local server that never answers: aborting a nock-delayed reply leaves the
      // interceptor's mock socket (and its HTTP parser) open, which jest reports as an open handle.
      const server = http.createServer(() => {});
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const { port } = server.address() as AddressInfo;

      try {
        await expect(
          HttpRequest.send({
            url: `http://127.0.0.1:${port}/test`,
            method: 'GET',
            timeout: 500,
          }),
        ).rejects.toThrow();
      } finally {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
      }
    });

    it('should return body for HTTP error responses', async () => {
      nock(baseUrl).get(testEndpoint).matchHeader('x-trace-id', 'test-trace-id-123').reply(503, { error: 'Network error' });

      const result = await HttpRequest.send({
        url: fullUrl,
        method: 'GET',
      });

      expect(result).toEqual({ error: 'Network error' });
    });

    it('should add trace id header when no headers provided', async () => {
      const mockResponse = { success: true };

      nock(baseUrl).get(testEndpoint).matchHeader('x-trace-id', 'test-trace-id-123').reply(200, mockResponse);

      const result = await HttpRequest.send({
        url: fullUrl,
        method: 'GET',
      });

      expect(result).toEqual(mockResponse);
      expect(getTraceId).toHaveBeenCalled();
    });
  });

  describe('sendHeadRequest', () => {
    const baseUrl = 'https://api.example.com';
    const testEndpoint = '/test';
    const fullUrl = `${baseUrl}${testEndpoint}`;

    it('should return specific header value from HEAD request', async () => {
      const headerValue = 'custom-header-value';

      nock(baseUrl).head(testEndpoint).reply(200, '', {
        'X-Custom-Header': headerValue,
        'Content-Length': '123',
      });

      const result = await HttpRequest.sendHeadRequest(
        {
          url: fullUrl,
          method: 'HEAD',
        },
        'x-custom-header',
      );

      expect(result).toBe(headerValue);
    });

    it('should return undefined for non-existent header', async () => {
      nock(baseUrl).head(testEndpoint).reply(200, '', {
        'Content-Length': '123',
      });

      const result = await HttpRequest.sendHeadRequest(
        {
          url: fullUrl,
          method: 'HEAD',
        },
        'non-existent-header',
      );

      expect(result).toBeUndefined();
    });

    it('should return undefined when header is missing on HTTP error response', async () => {
      nock(baseUrl).head(testEndpoint).reply(503, '');

      const result = await HttpRequest.sendHeadRequest(
        {
          url: fullUrl,
          method: 'HEAD',
        },
        'content-length',
      );

      expect(result).toBeUndefined();
    });
  });

  describe('Body Parser Methods', () => {
    describe('getRawBody', () => {
      it('should return middleware function with default max body size', () => {
        const middleware = HttpRequest.getRawBody();
        expect(typeof middleware).toBe('function');
      });

      it('should return middleware function with custom max body size', () => {
        const middleware = HttpRequest.getRawBody('5mb');
        expect(typeof middleware).toBe('function');
      });
    });

    describe('getJsonBodyParser', () => {
      it('should return JSON body parser with default limit', () => {
        const parser = HttpRequest.getJsonBodyParser();
        expect(parser).toBeDefined();
        expect(typeof parser).toBe('function');
      });

      it('should return JSON body parser with custom limit', () => {
        const parser = HttpRequest.getJsonBodyParser('5mb');
        expect(parser).toBeDefined();
        expect(typeof parser).toBe('function');
      });
    });

    describe('getUrlencodedBodyParser', () => {
      it('should return urlencoded body parser', () => {
        const parser = HttpRequest.getUrlencodedBodyParser();
        expect(parser).toBeDefined();
        expect(typeof parser).toBe('function');
      });
    });

    describe('getFormDataBodyParser', () => {
      it('should return form data body parser', () => {
        const parser = HttpRequest.getFormDataBodyParser();
        expect(parser).toBeDefined();
        expect(typeof parser).toBe('function');
      });
    });

    describe('getFormDataBodyParserInMemory', () => {
      it('should return function that creates multer middleware', () => {
        const parserFactory = HttpRequest.getFormDataBodyParserInMemory();
        expect(typeof parserFactory).toBe('function');

        const parser = parserFactory({ fileSize: 1000000 });
        expect(parser).toBeDefined();
        expect(typeof parser).toBe('function');
      });
    });

    describe('getXmlBodyParser', () => {
      it('should return XML body parser', () => {
        const parser = HttpRequest.getXmlBodyParser();
        expect(parser).toBeDefined();
        expect(typeof parser).toBe('function');
      });
    });
  });

  describe('Body Parser Behavior', () => {
    let app;

    const echoBody = (req, res) => res.json({ isUndefined: req.body === undefined, body: req.body ?? null });

    beforeEach(() => {
      app = express();
      app.all('/json', HttpRequest.getJsonBodyParser('1kb'), echoBody);
      app.all('/urlencoded', HttpRequest.getUrlencodedBodyParser(), echoBody);
      app.all('/raw', HttpRequest.getRawBody('1kb'), echoBody);
      app.use((error, req, res, _next) => res.status(error.status || 500).json({ type: error.type }));
    });

    describe('getJsonBodyParser', () => {
      it('should parse a JSON body', async () => {
        const response = await supertest(app).post('/json').set('Content-Type', 'application/json').send('{"a":1,"b":{"c":"привіт"}}');
        expect(response.status).toBe(200);
        expect(response.body).toEqual({ isUndefined: false, body: { a: 1, b: { c: 'привіт' } } });
      });

      it('should default body to an empty object for GET without body', async () => {
        const response = await supertest(app).get('/json');
        expect(response.status).toBe(200);
        expect(response.body).toEqual({ isUndefined: false, body: {} });
      });

      it('should default body to an empty object for a non-JSON content type', async () => {
        const response = await supertest(app).post('/json').set('Content-Type', 'text/plain').send('hello');
        expect(response.status).toBe(200);
        expect(response.body).toEqual({ isUndefined: false, body: {} });
      });

      it('should reject invalid JSON with 400', async () => {
        const response = await supertest(app).post('/json').set('Content-Type', 'application/json').send('{a:');
        expect(response.status).toBe(400);
        expect(response.body).toEqual({ type: 'entity.parse.failed' });
      });

      it('should reject a body over the limit with 413', async () => {
        const response = await supertest(app)
          .post('/json')
          .set('Content-Type', 'application/json')
          .send(JSON.stringify({ big: 'x'.repeat(2000) }));
        expect(response.status).toBe(413);
        expect(response.body).toEqual({ type: 'entity.too.large' });
      });
    });

    describe('getUrlencodedBodyParser', () => {
      it('should parse a urlencoded body without nesting', async () => {
        const response = await supertest(app)
          .post('/urlencoded')
          .set('Content-Type', 'application/x-www-form-urlencoded')
          .send('a=1&a=2&b[c]=3&q=hello+world');
        expect(response.status).toBe(200);
        expect(response.body).toEqual({ isUndefined: false, body: { a: ['1', '2'], 'b[c]': '3', q: 'hello world' } });
      });

      it('should default body to an empty object for GET without body', async () => {
        const response = await supertest(app).get('/urlencoded');
        expect(response.status).toBe(200);
        expect(response.body).toEqual({ isUndefined: false, body: {} });
      });
    });

    describe('getRawBody', () => {
      it('should read the body as a UTF-8 string', async () => {
        const response = await supertest(app).post('/raw').set('Content-Type', 'text/xml').send('<a>привіт</a>');
        expect(response.status).toBe(200);
        expect(response.body).toEqual({ isUndefined: false, body: '<a>привіт</a>' });
      });

      it('should read an empty string for GET without body', async () => {
        const response = await supertest(app).get('/raw');
        expect(response.status).toBe(200);
        expect(response.body).toEqual({ isUndefined: false, body: '' });
      });

      it('should reject a body over the limit with 413', async () => {
        const response = await supertest(app).post('/raw').set('Content-Type', 'text/plain').send('x'.repeat(2000));
        expect(response.status).toBe(413);
        expect(response.body).toEqual({ type: 'entity.too.large' });
      });
    });
  });

  describe('Express App Configuration Methods', () => {
    let mockApp;

    beforeEach(() => {
      mockApp = {
        use: jest.fn(),
      };
    });

    describe('parseBodyJson', () => {
      it('should configure app with JSON body parser with default size', () => {
        HttpRequest.parseBodyJson(mockApp);
        expect(mockApp.use).toHaveBeenCalledWith(expect.any(Function));
      });

      it('should configure app with JSON body parser with custom size', () => {
        HttpRequest.parseBodyJson(mockApp, '5mb');
        expect(mockApp.use).toHaveBeenCalledWith(expect.any(Function));
      });
    });

    describe('parseBodyUrlencoded', () => {
      it('should configure app with urlencoded body parser', () => {
        HttpRequest.parseBodyUrlencoded(mockApp);
        expect(mockApp.use).toHaveBeenCalledWith(expect.any(Function));
      });
    });
  });

  describe('Error Handling', () => {
    const baseUrl = 'https://api.example.com';
    const testEndpoint = '/test';
    const fullUrl = `${baseUrl}${testEndpoint}`;

    it('should handle HTTP error status codes', async () => {
      const errorResponse = { error: 'Not Found', message: 'Resource not found' };

      nock(baseUrl).get(testEndpoint).matchHeader('x-trace-id', 'test-trace-id-123').reply(404, errorResponse);

      // Note: The current implementation doesn't reject on HTTP error codes,
      // it only rejects on network errors. This test verifies current behavior.
      const result = await HttpRequest.send({
        url: fullUrl,
        method: 'GET',
      });

      expect(result).toEqual(errorResponse);
    });

    it('should handle malformed JSON gracefully', async () => {
      const malformedJson = '{"invalid": json}';

      nock(baseUrl).get(testEndpoint).matchHeader('x-trace-id', 'test-trace-id-123').reply(200, malformedJson);

      const result = await HttpRequest.send({
        url: fullUrl,
        method: 'GET',
      });

      // Should return the raw string when JSON parsing fails
      expect(result).toBe(malformedJson);
    });
  });
});

describe('Module Controller', () => {
  describe('GET /modules', () => {
    it('returns the configured modules', async () => {
      await ctx.app
        .request()
        .get('/modules')
        .expect(200)
        .expect((response) => {
          expect(response.body).toHaveProperty('data');
          expect(response.body.data).toEqual(getConfig().modules);
        });
    });
  });
});

describe('Monitor Controller', () => {
  describe('GET /monitor/system', () => {
    it('requires auth', async () => {
      await expectAuthRequired(ctx.app, 'get', '/monitor/system');
    });
  });
});

describe('Ping Controller', () => {
  const BASIC_AUTH_TOKEN_RAW = 'cGluZzpwaW5n';
  const BASIC_AUTH_TOKEN = `Basic ${BASIC_AUTH_TOKEN_RAW}`;

  describe('GET /test/ping', () => {
    it('returns a pong message', async () => {
      await ctx.app
        .request()
        .get('/test/ping')
        .expect(200)
        .expect((response) => {
          expect(response.body).toHaveProperty('data');
          expect(response.body.data).toMatchObject({ message: 'pong' });
        });
    });

    it('returns only pong and ignores health_check, payment and sign without auth', async () => {
      await ctx.app
        .request()
        .get('/test/ping?health_check=true&payment=true&sign=true')
        .expect(200)
        .expect((response) => {
          expect(response.body.data).toEqual({ message: 'pong' });
        });
    });
  });

  describe('POST /test/ping', () => {
    it('returns a pong message', async () => {
      await ctx.app
        .request()
        .post('/test/ping')
        .expect(200)
        .expect((response) => {
          expect(response.body.data).toMatchObject({ message: 'pong' });
        });
    });

    it('returns only pong and ignores health_check without auth', async () => {
      await ctx.app
        .request()
        .post('/test/ping?health_check=true')
        .expect(200)
        .expect((response) => {
          expect(response.body.data).toEqual({ message: 'pong' });
        });
    });
  });

  describe('/test/ping_with_auth', () => {
    allowBasicUser('ping', ['GET /test/ping_with_auth']);

    it('requires basic auth credentials', async () => {
      await ctx.app.request().get('/test/ping_with_auth?health_check=true').expect(401);
      await ctx.app.request().post('/test/ping_with_auth?health_check=true').expect(401);
    });

    it('rejects an unknown basic auth token', async () => {
      await ctx.app.request().get('/test/ping_with_auth').set('Authorization', 'Basic d3Jvbmc6d3Jvbmc=').expect(401);
    });

    it('returns pong and processPid when authenticated', async () => {
      getConfig().basic_auth.tokens.push(BASIC_AUTH_TOKEN_RAW);

      await ctx.app
        .request()
        .get('/test/ping_with_auth')
        .set('Authorization', BASIC_AUTH_TOKEN)
        .expect(200)
        .expect((response) => {
          expect(response.body.data).toMatchObject({ message: 'pong' });
          expect(typeof response.body.data.processPid).toBe('number');
          expect(response.body.data).not.toHaveProperty('authResponse');
        });
    });

    it('returns the dependency flags when authenticated and health_check is requested', async () => {
      getConfig().basic_auth.tokens.push(BASIC_AUTH_TOKEN_RAW);

      await ctx.app
        .request()
        .get('/test/ping_with_auth?health_check=true')
        .set('Authorization', BASIC_AUTH_TOKEN)
        .expect(200)
        .expect((response) => {
          expect(response.body.data).toMatchObject({ message: 'pong' });
          expect(response.body.data).toHaveProperty('authResponse');
          expect(response.body.data).toHaveProperty('notifyResponse');
          expect(response.body.data).toHaveProperty('registerServiceResponse');
        });
    }, 30000);
  });

  describe('GET /test/ping/services', () => {
    allowBasicUser('ping', ['GET /test/ping/services']);

    it('requires basic auth credentials', async () => {
      await ctx.app.request().get('/test/ping/services').expect(401);
      await ctx.app.request().get('/test/ping/services').set('Authorization', 'Basic d3Jvbmc6d3Jvbmc=').expect(401);
    });

    it('returns an aggregated ping response when authenticated', async () => {
      getConfig().basic_auth.tokens.push(BASIC_AUTH_TOKEN_RAW);

      await ctx.app
        .request()
        .get('/test/ping/services')
        .set('Authorization', BASIC_AUTH_TOKEN)
        .expect(200)
        .expect((response) => {
          expect(response.body.data).toHaveProperty('taskResponse');
        });
    }, 30000);
  });

  describe('GET /test/ping/committed-documents/:document_template_id', () => {
    allowBasicUser('ping', ['GET /test/ping/committed-documents/:document_template_id']);

    it('requires basic auth credentials', async () => {
      await ctx.app.request().get('/test/ping/committed-documents/placeholder').expect(401);
    });

    it('returns 404 instead of 500 when ping_documents is not configured', async () => {
      getConfig().basic_auth.tokens.push(BASIC_AUTH_TOKEN_RAW);
      delete getConfig().ping_documents;

      await ctx.app.request().get('/test/ping/committed-documents/placeholder').set('Authorization', BASIC_AUTH_TOKEN).expect(404);
    });

    it('returns 400 for a template that is not in the configured map', async () => {
      getConfig().basic_auth.tokens.push(BASIC_AUTH_TOKEN_RAW);
      getConfig().ping_documents = { committedDocumentsTemplateIdsToHoursMap: { known: 1 } };

      try {
        await ctx.app.request().get('/test/ping/committed-documents/placeholder').set('Authorization', BASIC_AUTH_TOKEN).expect(400);
      } finally {
        delete getConfig().ping_documents;
      }
    });
  });

  describe('error disclosure', () => {
    allowBasicUser('ping', ['GET /test/ping/committed-documents/:document_template_id']);

    it('does not leak SQL text of a forced 5xx', async () => {
      getConfig().basic_auth.tokens.push(BASIC_AUTH_TOKEN_RAW);
      getConfig().ping_documents = { committedDocumentsTemplateIdsToHoursMap: { known: 1 } };
      const spy = jest
        .spyOn(getModels().document, 'checkExists')
        .mockRejectedValue(new Error('SequelizeDatabaseError: relation "documents" does not exist'));

      try {
        const response = await ctx.app.request().get('/test/ping/committed-documents/known').set('Authorization', BASIC_AUTH_TOKEN).expect(500);
        expect(response.body.error.message).toBe('Internal server error');
        expect(JSON.stringify(response.body)).not.toMatch(/Sequelize|documents/);
        expect(response.body.traceId).toBeDefined();
      } finally {
        spy.mockRestore();
        delete getConfig().ping_documents;
      }
    });

    it('does not leak parser details of a malformed JSON body', async () => {
      const response = await ctx.app.request().post('/test/ping').set('Content-Type', 'application/json').send('{"a": SECRET');
      expect(response.status).toBeLessThan(500);
      expect(JSON.stringify(response.body)).not.toContain('SECRET');
    });
  });

  describe('GET /healthz', () => {
    it('returns ok status', async () => {
      await ctx.app
        .request()
        .get('/healthz')
        .expect(200)
        .expect((response) => {
          expect(response.body.data).toEqual({ status: 'ok' });
        });
    });
  });
});

describe('Authenticated routes: validation and not-found paths', () => {
  const USER_ID = '61efddaa351d6219eee09043';
  const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000';

  const individualRoutes = Object.entries(routes as Record<string, any>)
    .filter(([, description]) => Array.isArray(description.auth) && description.auth.includes('individual'))
    .map(([key]) => key.split(' '))
    // Answers 401 to users who are not a head of the unit (covered separately below).
    .filter(([, path]) => path !== '/units/:id/as-head');

  const send = async (method: string, path: string, body?: object) => {
    const { jwt, payload } = ctx.app.generateUserToken(USER_ID);
    ctx.app.nockId.get('/user/info').query({ access_token: payload.authTokens.accessToken }).once().reply(200, {
      userId: USER_ID,
      role: 'individual',
      services: {},
    });
    const request = ctx.app.request()[method.toLowerCase()](path).set('token', jwt);
    return body ? request.send(body) : request;
  };

  it('has individual routes to check', () => {
    expect(individualRoutes.length).toBeGreaterThan(50);
  });

  it.each(individualRoutes)('%s %s with an empty request is routed and answers JSON for an authenticated user', async (method, path) => {
    const url = path.replace(/:[A-Za-z_]+/g, UNKNOWN_ID);
    const response = await send(method, url, ['POST', 'PUT', 'PATCH'].includes(method) ? {} : undefined);
    expect(response.status).not.toBe(401);
    expect(response.status).not.toBe(405);
    expect(response.headers['content-type']).toMatch(/json/);
  });

  it('GET /units/:id/as-head answers 401 to a user who is not the head of the unit', async () => {
    const response = await send('GET', `/units/${UNKNOWN_ID}/as-head`);
    expect(response.status).toBe(401);
  });
});
