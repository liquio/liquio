import { TestApp, TEST_AUTH_HEADER } from './test-app';

const PARSER_TEXTS = ['Unexpected token', 'is not valid JSON'];

const CASES: [string, string, string[]][] = [
  ['an unquoted value', '{"secret": oops', ['secret', 'oops']],
  ['a bare word', 'topsecretvalue', ['topsecret', 'secretvalue']],
  ['a long body', `{"first":"${'a'.repeat(120)}","token":oopsunquoted,"last":"${'b'.repeat(120)}"}`, ['token', 'oops', 'aaaa', 'bbbb']],
];

describe('Malformed JSON body', () => {
  // Express's default handler prints the parser error to stderr unless the environment is `test`.
  const originalNodeEnv = process.env.NODE_ENV;
  beforeAll(() => {
    process.env.NODE_ENV = 'development';
  });
  afterAll(() => {
    process.env.NODE_ENV = originalNodeEnv;
  });

  const ctx = TestApp.use();

  it.each(CASES)('answers %s with a generic 400 and logs one safe entry', async (_name, body, fragments) => {
    const stderr = jest.spyOn(process.stderr, 'write');
    const consoleError = jest.spyOn(console, 'error');
    const logStart = ctx.app.log.getLogs().length;

    const response = await ctx.app
      .request()
      .post('/containers')
      .set('Authorization', TEST_AUTH_HEADER)
      .set('Content-Type', 'application/json')
      .send(body)
      .expect(400);

    const traceId = response.headers['x-trace-id'];
    const entries = ctx.app.log.getLogs().slice(logStart);
    expect(traceId).toBeTruthy();
    expect(response.body).toEqual({ error: { message: 'Invalid JSON body' }, traceId });
    expect(entries.filter(([type]) => type === 'http-error')).toEqual([
      ['http-error', { message: 'Invalid JSON body', status: 400, traceId }, 'error'],
    ]);
    for (const text of [...fragments, ...PARSER_TEXTS]) {
      expect(response.text).not.toContain(text);
      expect(JSON.stringify(entries)).not.toContain(text);
    }
    expect(stderr).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
    stderr.mockRestore();
    consoleError.mockRestore();
  });

  it('parses a valid JSON body', async () => {
    const response = await ctx.app
      .request()
      .post('/containers')
      .set('Authorization', TEST_AUTH_HEADER)
      .set('Content-Type', 'application/json')
      .send('{"name":"valid-json"}')
      .expect(200);

    expect(response.body.data).toMatchObject({ name: 'valid-json' });
  });

  it('stores malformed JSON uploaded to POST /files as the raw file content', async () => {
    const content = '{"secret": oops';

    const uploaded = await ctx.app
      .request()
      .post('/files')
      .query({ name: 'broken.json', container_id: 1 })
      .set('Authorization', TEST_AUTH_HEADER)
      .set('Content-Type', 'application/json')
      .send(content)
      .expect(200);

    expect(uploaded.body.data).toMatchObject({ contentType: 'application/json', contentLength: content.length });
  });
});
