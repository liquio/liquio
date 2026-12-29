import { Body, Controller, INestApplication, Post, Req } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { applyBodyLimit } from '../src/common/body-limit';

@Controller('echo')
class EchoController {
  @Post()
  echo(@Body() body: unknown, @Req() req: { body?: unknown }) {
    return { type: typeof req.body, body: body ?? null };
  }
}

describe('applyBodyLimit (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ controllers: [EchoController] }).compile();
    app = moduleRef.createNestApplication();
    applyBodyLimit(app, '1kb');
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  const server = () => app.getHttpServer();

  it('parses valid JSON', async () => {
    const res = await request(server()).post('/echo').send({ a: 1 }).expect(201);
    expect(res.body.body).toEqual({ a: 1 });
  });

  it('answers 400 for malformed JSON', async () => {
    const res = await request(server()).post('/echo').set('Content-Type', 'application/json').send('{"secret": oops').expect(400);
    expect(res.body.statusCode).toBe(400);
  });

  it('answers 413 for JSON over the limit', async () => {
    await request(server())
      .post('/echo')
      .send({ a: 'x'.repeat(5000) })
      .expect(413);
  });

  it("accepts JSON over Nest's own default when the limit allows it", async () => {
    const moduleRef = await Test.createTestingModule({ controllers: [EchoController] }).compile();
    const largeApp = moduleRef.createNestApplication();
    applyBodyLimit(largeApp, '300kb');
    await largeApp.init();

    const res = await request(largeApp.getHttpServer())
      .post('/echo')
      .send({ a: 'x'.repeat(200 * 1024) });

    expect(res.status).toBe(201);
    await largeApp.close();
  });

  it('answers 413 for urlencoded over the limit', async () => {
    await request(server())
      .post('/echo')
      .type('form')
      .send('a=' + 'x'.repeat(5000))
      .expect(413);
  });

  it('parses nested urlencoded keys (extended)', async () => {
    const res = await request(server()).post('/echo').type('form').send('a[b]=1').expect(201);
    expect(res.body.body).toEqual({ a: { b: '1' } });
  });

  it('copes with deeply nested urlencoded keys', async () => {
    const res = await request(server())
      .post('/echo')
      .type('form')
      .send('a' + '[b]'.repeat(50) + '=1');
    expect(res.status).toBeLessThan(500);
  });

  it('copes with no body', async () => {
    const res = await request(server()).post('/echo').expect(201);
    expect(res.status).toBe(201);
  });

  it('copes with a non-JSON content type', async () => {
    const res = await request(server()).post('/echo').set('Content-Type', 'text/plain').send('hello');
    expect(res.status).toBeLessThan(500);
  });

  it('answers 415 for an unsupported charset', async () => {
    await request(server()).post('/echo').set('Content-Type', 'application/json; charset=iso-8859-1').send('{"a":1}').expect(415);
  });
});
