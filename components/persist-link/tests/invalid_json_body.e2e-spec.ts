import { getLog } from '../src/lib/context';
import { TestApp, config } from './test_app';

const PARSER_TEXTS = ['Unexpected token', 'is not valid JSON'];

const MALFORMED_BODIES = [
  { name: 'an unquoted value', body: '{"secret": oops', fragments: ['secret', 'oops'] },
  { name: 'a bare word', body: 'topsecretvalue', fragments: ['topsecr'] },
  {
    name: 'a long body with an unquoted value in the middle',
    body: `{"first":"${'a'.repeat(120)}","card":hidden4111value,"last":"${'b'.repeat(120)}"}`,
    fragments: ['hidden4111', 'card', 'aaaaa', 'bbbbb'],
  },
];

describe('Malformed JSON body', () => {
  const ctx = TestApp.use();
  const token = 'persist-link-json-token';

  beforeEach(async () => {
    config.auth.tokens = [token];
    config.link_generator.secretKey = '12345678901234567890123456789012';
    config.link_generator.cryptIv = '1234567890123456';
  });

  const post = (body: string) => ctx.app.request().post('/link').set('token', token).set('Content-Type', 'application/json').send(body);

  it.each(MALFORMED_BODIES)('should not echo or log any part of $name', async ({ body, fragments }) => {
    await ctx.setup();
    const logSave = getLog().save as jest.Mock;
    logSave.mockClear();
    const consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => jest.spyOn(console, method));

    const response = await post(body).expect(400);

    const traceId = response.body.error.traceId;
    expect(traceId).toEqual(expect.any(String));
    expect(response.body).toEqual({ error: { message: 'Invalid JSON body', code: 400, traceId } });
    expect(logSave.mock.calls).toEqual([['error', { message: 'Invalid JSON body', status: 400, traceId }, 'error']]);

    const output = JSON.stringify([logSave.mock.calls, ...consoleSpies.map((spy) => spy.mock.calls)]);
    for (const text of [...fragments, ...PARSER_TEXTS]) {
      expect(response.text).not.toContain(text);
      expect(output).not.toContain(text);
    }
    consoleSpies.forEach((spy) => spy.mockRestore());
  });

  it('should keep the answer for a body over the limit', async () => {
    const maxBodySize = config.server.maxBodySize;
    config.server.maxBodySize = '1kb';
    try {
      await ctx.setup();

      const response = await post(JSON.stringify({ value: 'a'.repeat(2000) })).expect(413);

      expect(response.body).toEqual({ error: { message: 'Payload Too Large', code: 413, traceId: response.body.error.traceId } });
    } finally {
      config.server.maxBodySize = maxBodySize;
    }
  });

  it('should still parse a valid JSON body', async () => {
    await ctx.setup();

    await post(JSON.stringify({ type: 'simple', options: { url: 'https://example.com' } })).expect(200);
  });
});
