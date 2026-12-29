import { Body, Controller, INestApplication, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { IsString } from 'class-validator';
import nock from 'nock';
import request from 'supertest';

import { AppModule } from 'src/app.module';
import { configureApp } from 'src/app.setup';
import { LoggerService } from '@components/observability/logger.service';
import { ObservabilityModule } from '@components/observability/observability.module';
import { setConfig, TEST_AUTH_PASSWORD, TEST_AUTH_USERNAME } from './helpers/create-app';
import { LogCapture } from './helpers/log-capture';

const LONG_BODY = `{"first": "${'a'.repeat(100)}", "middle": hunter2value, "last": "${'b'.repeat(100)}"}`;

class NamedDto {
  @IsString()
  name: string;
}

// No route of the service takes a validated DTO, so the check brings its own.
@Controller('e2e/dto')
class DtoController {
  @Post('check')
  check(@Body() body: NamedDto) {
    return body;
  }
}

describe('Invalid JSON body (e2e)', () => {
  let app: INestApplication;
  let capture: LogCapture;
  let restore: () => void;

  beforeAll(async () => {
    if (!nock.isActive()) nock.activate();
    nock.disableNetConnect();
    nock.enableNetConnect(/127\.0\.0\.1|localhost/);
    restore = setConfig({
      services: { 'e2e-http': { isEnabled: true, class: 'HttpProvider', options: { baseUrl: 'http://upstream.e2e.test' } } },
    });
    const moduleFixture = await Test.createTestingModule({ imports: [AppModule], controllers: [DtoController] }).compile();
    const logger = new LoggerService(ObservabilityModule.getAlsInstance());
    app = moduleFixture.createNestApplication({ logger });
    configureApp(app, logger);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    restore();
    nock.cleanAll();
    nock.enableNetConnect();
    nock.restore();
  });

  beforeEach(() => {
    capture = new LogCapture().start();
  });

  afterEach(() => {
    capture.stop();
  });

  const post = (body: string, type = 'application/json') =>
    request(app.getHttpServer()).post('/e2e-http/get').auth(TEST_AUTH_USERNAME, TEST_AUTH_PASSWORD).set('Content-Type', type).send(body);

  const expectNoLeak = (text: string) => {
    for (const fragment of ['secret', 'oops', 'hunter2', 'aaaaa', 'bbbbb', 'Unexpected token', 'is not valid JSON']) {
      expect(text).not.toContain(fragment);
    }
  };

  it.each([
    ['an unquoted value', '{"secret": oops'],
    ['a bare word', 'topsecretvalue'],
    ['a long body', LONG_BODY],
  ])('answers and logs %s without quoting the body', async (_name, body) => {
    const res = await post(body).expect(400);

    expect(res.body).toEqual({
      data: {
        result: { statusCode: 400, timestamp: expect.any(String), path: '/e2e-http/get' },
        message: 'BadRequestException: Invalid JSON body',
      },
    });
    expect(new Date(res.body.data.result.timestamp).toISOString()).toBe(res.body.data.result.timestamp);
    expectNoLeak(res.text);

    const entries = capture.all.map((line) => line.json).filter(Boolean);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toEqual(expect.objectContaining({ type: 'http-error', level: 'error' }));
    expect(entries[0].data).toStrictEqual({ message: 'Invalid JSON body', status: 400, traceId: expect.any(String) });
    expect(entries[0].data.traceId).toBeTruthy();
    expect(entries[0].traceId).toBe(entries[0].data.traceId);
    expectNoLeak(capture.all.map((line) => line.raw).join('\n'));
  });

  it('logs the incoming trace id', async () => {
    await post('{"secret": oops').set('x-trace-id', 'trace-1').expect(400);

    const [entry] = capture.find(capture.all, 'http-error');
    expect(entry.traceId).toBe('trace-1');
    expect(entry.data.traceId).toBe('trace-1');
  });

  it('keeps CORS headers on the answer', async () => {
    const res = await post('{"secret": oops').set('Origin', 'http://front.e2e.test').expect(400);

    expect(res.headers['access-control-allow-origin']).toBe('*');
  });

  it('keeps validation messages for a well-formed body', async () => {
    const res = await request(app.getHttpServer()).post('/e2e/dto/check').auth(TEST_AUTH_USERNAME, TEST_AUTH_PASSWORD).send({}).expect(400);

    expect(res.body.data.message).toBe('BadRequestException: name must be a string');
    expect(capture.find(capture.all, 'http-error')).toHaveLength(0);
  });

  it('answers 413 to a body over the parser limit', async () => {
    const res = await post(JSON.stringify({ value: 'a'.repeat(101 * 1024) })).expect(413);

    expect(res.body).toEqual({
      data: {
        result: { statusCode: 413, timestamp: expect.any(String), path: '/e2e-http/get' },
        message: expect.any(String),
      },
    });
    expect(res.body.data.message).not.toContain('Invalid JSON body');
  });

  it.each([
    ['JSON', 'application/json', '{"url":"/api"}'],
    ['urlencoded', 'application/x-www-form-urlencoded', 'url=%2Fapi'],
  ])('still parses a valid %s body', async (_name, type, body) => {
    const upstream = nock('http://upstream.e2e.test').get('/api').reply(200, {});

    await post(body, type).expect(200);

    expect(upstream.isDone()).toBe(true);
  });
});
