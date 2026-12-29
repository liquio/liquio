import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AppModule } from 'src/app.module';
import { configureApp } from 'src/app.setup';
import { PDF_GENERATOR_TOKEN } from 'src/modules/pdf/interfaces/pdf-generator.interface';
import { captureLogs } from './helpers/log-capture';
import { TEST_AUTH_PASSWORD, TEST_AUTH_USERNAME } from './setup-env';

const ANSWER = { statusCode: 400, message: 'Invalid JSON body' };

const BODIES = [
  ['an unquoted value', '{"secret": oops'],
  ['a bare word', 'topsecretvalue'],
  ['a long body', `{"filler":"${'f'.repeat(150)}","secret": topsecretvalue,"tail":"${'z'.repeat(100)}"}`],
];

const LEAKS = ['secret', 'oops', 'fffff', 'zzzzz', 'Unexpected token', 'is not valid JSON'];

describe('Malformed JSON body (e2e)', () => {
  let app: INestApplication;
  let generate: jest.Mock;
  let logs: ReturnType<typeof captureLogs>;

  beforeAll(async () => {
    generate = jest.fn().mockResolvedValue(Buffer.from('pdf'));
    const moduleFixture = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PDF_GENERATOR_TOKEN)
      .useValue({ generateFromTemplate: generate })
      .compile();

    app = moduleFixture.createNestApplication({ bodyParser: false });
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    generate.mockClear();
    logs = captureLogs();
  });

  afterEach(() => {
    logs.restore();
  });

  const post = (path: string, body: string) =>
    request(app.getHttpServer()).post(path).auth(TEST_AUTH_USERNAME, TEST_AUTH_PASSWORD).set('Content-Type', 'application/json').send(body);

  describe.each(['/test/ping', '/pdf'])('POST %s', (path) => {
    it.each(BODIES)('answers %s without quoting it and logs one safe entry', async (_name, body) => {
      const res = await post(path, body).expect(400);

      expect(res.body).toEqual(ANSWER);
      const errors = logs.byType('http-error');
      expect(errors).toHaveLength(1);
      expect(errors[0].level).toBe('error');
      expect(errors[0].data).toEqual({ message: 'Invalid JSON body', status: 400, traceId: res.headers['x-trace-id'] });
      for (const leak of LEAKS) {
        expect(res.text).not.toContain(leak);
        expect(logs.raw()).not.toContain(leak);
      }
      expect(generate).not.toHaveBeenCalled();
    });
  });

  it('takes the trace ID from x-trace-id', async () => {
    const res = await post('/pdf', BODIES[0][1]).set('x-trace-id', 'trace-1').expect(400);

    const [entry] = logs.byType('http-error');
    expect(res.headers['x-trace-id']).toBe('trace-1');
    expect(entry).toMatchObject({ traceId: 'trace-1', data: { traceId: 'trace-1' } });
  });

  it('generates a trace ID without the header', async () => {
    const res = await post('/pdf', BODIES[0][1]).expect(400);

    const [entry] = logs.byType('http-error');
    const traceId = res.headers['x-trace-id'];
    expect(traceId).toBeTruthy();
    expect(entry).toMatchObject({ traceId, data: { traceId } });
  });

  it('rejects malformed JSON without an allowed token before reading it', async () => {
    await request(app.getHttpServer())
      .post('/pdf')
      .auth(TEST_AUTH_USERNAME, 'wrong')
      .set('Content-Type', 'application/json')
      .send(BODIES[0][1])
      .expect(401);

    expect(logs.byType('http-error')).toHaveLength(0);
  });

  it('keeps the answer for a body over the limit', async () => {
    const res = await post('/test/ping', JSON.stringify({ filler: 'a'.repeat(200 * 1024) })).expect(413);

    expect(res.body).toEqual({ statusCode: 413, message: 'request entity too large' });
    expect(logs.byType('http-error')).toHaveLength(0);
  });

  it('parses a valid JSON body', async () => {
    await post('/pdf', JSON.stringify({ html: '<p>ok</p>' })).expect(201);

    expect(generate).toHaveBeenCalledTimes(1);
  });
});
