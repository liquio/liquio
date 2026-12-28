import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AppModule } from '../src/app.module';
import { applyBodyLimit } from '../src/common/body-limit';
import { captureLogs, createE2eApp } from './helpers/create-app';

const ANSWER = { message: 'Invalid JSON body', error: 'Bad Request', statusCode: 400 };

// The parser quotes a slice of each of these in its own error message
const BODIES: Array<[string, string]> = [
  ['an unquoted value', '{"secret": oops'],
  ['a bare word', 'topsecretvalue'],
  ['a long body', `{"first":"${'x'.repeat(120)}","key": topsecretvalue,"last":"${'y'.repeat(120)}"}`],
];

const LEAKS = /secret|oops|xxxx|yyyy|Unexpected token|is not valid JSON/;

async function createBodyLimitOnlyApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication();
  applyBodyLimit(app);
  await app.init();
  return app;
}

function postJson(app: INestApplication, body: string) {
  return request(app.getHttpServer()).post('/x509/signature-info').set('Content-Type', 'application/json').send(body);
}

describe.each([
  ['configureApp', () => createE2eApp()],
  ['applyBodyLimit only', createBodyLimitOnlyApp],
])('malformed JSON answer with %s (e2e)', (_name, createApp) => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it.each(BODIES)('is generic for %s', async (_case, body) => {
    const res = await postJson(app, body).expect(400);

    expect(res.body).toEqual(ANSWER);
    expect(res.text).not.toMatch(LEAKS);
  });
});

describe('malformed JSON log entry (e2e)', () => {
  let app: INestApplication;
  let logs: ReturnType<typeof captureLogs>;
  let output: string[];

  beforeAll(async () => {
    app = await createE2eApp();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    logs = captureLogs();
    output = [];
    for (const stream of [process.stdout, process.stderr]) {
      const write = stream.write.bind(stream);
      jest.spyOn(stream, 'write').mockImplementation((chunk: string | Uint8Array) => {
        output.push(String(chunk));
        return write(chunk);
      });
    }
  });

  afterEach(() => {
    jest.restoreAllMocks();
    logs.stop();
  });

  it.each(BODIES)('is single and safe for %s', async (_case, body) => {
    await postJson(app, body).expect(400);

    expect(logs.lines).toHaveLength(1);
    const [line] = logs.lines;
    expect(line.type).toBe('http-error');
    expect(line.level).toBe('error');
    expect(line.data).toEqual({ message: 'Invalid JSON body', status: 400, traceId: line.traceId });
    expect(output.join('')).not.toMatch(LEAKS);
  });

  it('takes the trace ID from x-trace-id', async () => {
    await postJson(app, '{"secret": oops').set('x-trace-id', 'trace-1').expect(400);

    expect(logs.lines[0].data.traceId).toBe('trace-1');
    expect(logs.lines[0].traceId).toBe('trace-1');
  });

  it('generates a trace ID without the header', async () => {
    await postJson(app, '{"secret": oops').expect(400);

    expect(logs.lines[0].traceId).toEqual(expect.stringMatching(/.+/));
    expect(logs.lines[0].data.traceId).toBe(logs.lines[0].traceId);
  });
});

describe('other 400 and 413 answers (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createE2eApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('keeps the signature parsing message', async () => {
    const res = await postJson(app, JSON.stringify({ sign: 'bm90LWEtc2lnbmF0dXJl' })).expect(400);

    expect(res.body.message).toBe('Invalid signature data');
  });

  it('keeps the validation message', async () => {
    const res = await postJson(app, JSON.stringify({ unknown: 1 })).expect(400);

    expect(res.body.message).toBe('property unknown should not exist; Sign is required');
  });

  it('keeps the answer for a body over the limit', async () => {
    const res = await postJson(app, JSON.stringify({ sign: 'a'.repeat(11 * 1024 * 1024) })).expect(413);

    expect(res.body.message).toBe('request entity too large');
  });
});
