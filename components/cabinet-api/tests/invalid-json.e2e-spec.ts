import { inspect } from 'node:util';

import type { Response as SupertestResponse } from 'supertest';

import { getLog } from '../src/lib/context';
import { TestApp } from './test-app';

const PARSER_TEXT = /Unexpected token|is not valid JSON/;

const BODIES: [string, string, RegExp][] = [
  ['an unquoted value', '{"secret": oops', /oops|"secret/],
  ['a bare word', 'topsecretvalue', /topsecret|secretvalue|opsecret/],
  [
    'a long body with an unquoted value in the middle',
    `{"data":"${'a'.repeat(150)}","password": hunterValue,"tail":"${'b'.repeat(100)}"}`,
    /hunter|password|aaaaa|bbbbb/,
  ],
];

describe('Invalid JSON body', () => {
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
    jest.restoreAllMocks();
    await TestApp.afterEach();
  });

  const routerParserRequest = () => app.request().get('/test/ping');

  const authParserRequest = () => {
    const { jwt, payload } = app.generateUserToken();
    app.mockUserInfo(payload.authTokens.accessToken);
    return app.request().post('/totp/enable').set('token', jwt);
  };

  describe.each([
    ['GET /test/ping (router parser)', routerParserRequest],
    ['POST /totp/enable (auth controller parser)', authParserRequest],
  ])('%s', (_route, request) => {
    it.each(BODIES)('answers and logs generically for %s', async (_name, body, fragment) => {
      const save = jest.spyOn(getLog(), 'save');
      const consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => jest.spyOn(console, method));

      const response: SupertestResponse = await request().set('Content-Type', 'application/json').send(body).expect(400);

      const { traceId } = response.body;
      expect(traceId).toEqual(expect.any(String));
      expect(response.body).toStrictEqual({ error: { message: 'Invalid JSON body' }, traceId });
      expect(response.text).not.toMatch(fragment);
      expect(response.text).not.toMatch(PARSER_TEXT);

      const errorEntries = save.mock.calls.filter(([type]) => type === 'proxy-error');
      expect(errorEntries).toStrictEqual([['proxy-error', { message: 'Invalid JSON body', status: 400, traceId }]]);

      const output = inspect([save.mock.calls, ...consoleSpies.map((spy) => spy.mock.calls)], { depth: null, maxStringLength: null });
      expect(output).not.toMatch(fragment);
      expect(output).not.toMatch(PARSER_TEXT);
    });
  });

  it('keeps the status and text of a body over the limit', async () => {
    const response: SupertestResponse = await routerParserRequest()
      .send({ data: 'x'.repeat(2048) })
      .expect(413);

    expect(response.body.error.message).toBe('request entity too large');
  });

  it('still parses a valid JSON body', async () => {
    app.nockId
      .post('/totp/enable', (body) => JSON.stringify(body).includes('123456'))
      .query(true)
      .reply(200, { success: true });

    await authParserRequest().send({ code: '123456' }).expect(200);
  });
});
