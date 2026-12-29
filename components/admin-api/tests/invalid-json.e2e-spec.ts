import { inspect } from 'node:util';

import type { Response as SupertestResponse } from 'supertest';

import { getLog } from '../src/lib/context';
import { asAdmin } from './fixtures/auth';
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
  const ctx = TestApp.use();

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each(BODIES)('answers and logs generically for %s', async (_name, body, fragment) => {
    const save = jest.spyOn(getLog(), 'save');
    const consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => jest.spyOn(console, method));

    const response: SupertestResponse = await ctx.app.request().get('/test/ping').set('Content-Type', 'application/json').send(body).expect(400);

    const { traceId } = response.body;
    expect(traceId).toEqual(expect.any(String));
    expect(response.body).toStrictEqual({ error: { message: 'Invalid JSON body', code: 400 }, traceId });
    expect(response.text).not.toMatch(fragment);
    expect(response.text).not.toMatch(PARSER_TEXT);

    const errorEntries = save.mock.calls.filter(([type]) => type === 'http-error');
    expect(errorEntries).toStrictEqual([['http-error', { message: 'Invalid JSON body', status: 400, traceId }]]);

    const output = inspect([save.mock.calls, ...consoleSpies.map((spy) => spy.mock.calls)], { depth: null, maxStringLength: null });
    expect(output).not.toMatch(fragment);
    expect(output).not.toMatch(PARSER_TEXT);
  });

  it('keeps the status and text of a body over the limit', async () => {
    // Just over the 20mb limit of the config template.
    const response: SupertestResponse = await ctx.app
      .request()
      .get('/test/ping')
      .send({ data: 'x'.repeat(21 * 1024 * 1024) })
      .expect(413);

    expect(response.body.error.message).toBe('request entity too large');
  });

  it('still parses a valid JSON body', async () => {
    const response: SupertestResponse = await asAdmin(ctx.app, 'post', '/snippet-groups').send({ name: 'valid-json-group' }).expect(200);

    expect(response.body.data.name).toBe('valid-json-group');
  });
});
