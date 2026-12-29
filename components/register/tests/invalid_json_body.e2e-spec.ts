import { getLog } from '../src/lib/context';
import { TestHarness } from './test-harness';

const validAuth = 'Basic dGVzdDp0ZXN0LXBhc3MtMTIzNA==';
const longBody = `{"a":"${'x'.repeat(100)}","b": topsecretvalue,"c":"${'y'.repeat(100)}"}`;
const fragments = /oops|topsecret|xxxxx|yyyyy|Unexpected token|is not valid JSON/;

describe('malformed JSON body', () => {
  let testHarness: TestHarness;
  let save: jest.SpyInstance;
  let output: string[];

  beforeAll(async () => {
    testHarness = new TestHarness();
    await testHarness.setup({ useDatabase: true });
  }, 120000); // boots testcontainers; slow on loaded CI runners

  afterAll(async () => {
    await testHarness.teardown();
  });

  beforeEach(() => {
    output = [];
    const capture = (...args: unknown[]) => {
      output.push(args.map(String).join(' '));
      return true;
    };
    save = jest.spyOn(getLog(), 'save');
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      jest.spyOn(console, method).mockImplementation(capture);
    }
    jest.spyOn(process.stdout, 'write').mockImplementation(capture);
    jest.spyOn(process.stderr, 'write').mockImplementation(capture);
  });

  afterEach(() => jest.restoreAllMocks());

  const post = (path: string, body: string, token?: string) => {
    const request = testHarness.request().post(path).set('Content-Type', 'application/json').set('x-trace-id', 'e2e-trace');
    return (token ? request.set('Authorization', token) : request).send(body);
  };

  const errorEntries = () => save.mock.calls.filter(([type]) => type === 'error');

  describe.each(['/records', '/records/bulk'])('POST %s', (path) => {
    it.each([
      ['an unquoted value', '{"secret": oops'],
      ['a bare word', 'topsecretvalue'],
      ['a long body', longBody],
    ])('answers generically for %s and logs no fragment of it', async (_name, body) => {
      const response = await post(path, body, validAuth);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: { message: 'Invalid JSON body', code: 400 } });
      expect(errorEntries()).toStrictEqual([['error', { message: 'Invalid JSON body', status: 400, traceId: 'e2e-trace' }, 'error']]);
      expect(JSON.stringify(save.mock.calls) + output.join('\n')).not.toMatch(fragments);
    });
  });

  it('rejects a bulk request without an allowed token before reading the body', async () => {
    const response = await post('/records/bulk', 'topsecretvalue');

    expect(response.status).toBe(401);
    expect(errorEntries()).toEqual([]);
    expect(JSON.stringify(save.mock.calls) + output.join('\n')).not.toMatch(fragments);
  });
});
