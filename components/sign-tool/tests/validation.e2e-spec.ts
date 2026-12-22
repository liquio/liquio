import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';

import { INestApplication } from '@nestjs/common';
import request from 'supertest';

import { createE2eApp, pinClock, setEnv } from './helpers/create-app';

const mocks = path.join(__dirname, '..', 'src', 'x509', '__mocks__');
const sample1 = fs.readFileSync(path.join(mocks, 'sample-1.json'));
const sign1 = fs.readFileSync(path.join(mocks, 'sample-1.json.p7s')).toString('base64');

describe('x509 validation (e2e)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    // The production default limit, so that an oversized property name reaches the pipe
    const restore = setEnv({
      LIQUIO_CFG_SIGN_TOOL_server: JSON.stringify({ host: '127.0.0.1', port: 0, acceptedBodySize: '10mb' }),
    });
    try {
      app = await createE2eApp();
    } finally {
      restore();
    }
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(() => pinClock());
  afterEach(() => jest.useRealTimers());

  it.each([
    ['signature-info', { sign: sign1 }],
    ['verify-hash', { hash: crypto.createHash('sha256').update(sample1).digest('base64'), sign: sign1 }],
    ['hash-data', { data: 'aGVsbG8=' }],
    ['hash-to-internal-signature', { hash: sign1, content: sample1.toString('base64') }],
  ])('rejects an unknown field on %s', async (route, body) => {
    const res = await http()
      .post(`/x509/${route}`)
      .send({ ...body, foo: 1 })
      .expect(400);
    expect(res.body).toEqual({ statusCode: 400, message: 'property foo should not exist', error: 'Bad Request' });
  });

  it('rejects an empty verify-hash body', async () => {
    const res = await http().post('/x509/verify-hash').send({}).expect(400);
    expect(typeof res.body.message).toBe('string');
  });

  it('rejects a numeric sign', async () => {
    const res = await http().post('/x509/verify-hash').send({ sign: 123, hash: 'x' }).expect(400);
    expect(res.body.message).toBe('sign must be a string');
  });

  it('rejects a string boolean', async () => {
    await http().post('/x509/hash-data').send({ data: 'aGVsbG8=', isReturnAsBase64: 'true' }).expect(400);
  });

  it('rejects an array body', async () => {
    const res = await http()
      .post('/x509/signature-info')
      .send([{ sign: sign1 }])
      .expect(400);
    expect(typeof res.body.message).toBe('string');
  });

  it('rejects without echoing submitted values', async () => {
    const res = await http().post('/x509/verify-hash').send({ sign: 123456789, hash: 'x', foo: 'secret-value' }).expect(400);
    expect(JSON.stringify(res.body)).not.toContain('secret-value');
    expect(JSON.stringify(res.body)).not.toContain('123456789');
  });

  it('rejects a huge property name with a bounded message', async () => {
    const name = 'a'.repeat(100_000);
    const res = await http()
      .post('/x509/hash-data')
      .send({ data: 'aGVsbG8=', [name]: 1 })
      .expect(400);
    expect(res.body.message.length).toBeLessThanOrEqual(1024);
    expect(JSON.stringify(res.body)).not.toContain(name);
  });

  it('rejects many unknown properties with a bounded message', async () => {
    const unknown = Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`k${i}`, i]));
    const res = await http()
      .post('/x509/hash-data')
      .send({ data: 'aGVsbG8=', ...unknown })
      .expect(400);
    expect(res.body.message.length).toBeLessThanOrEqual(1024);
    expect(res.body.message.endsWith('; ...')).toBe(true);
  });

  it('rejects a body with a huge number of properties', async () => {
    const unknown = Object.fromEntries(Array.from({ length: 80_000 }, (_, i) => [`k${i}`, i]));
    const res = await http()
      .post('/x509/hash-data')
      .send({ data: 'aGVsbG8=', ...unknown })
      .expect(400);
    expect(res.body).toEqual({ statusCode: 400, message: 'Too many properties', error: 'Bad Request' });
  });

  it.each([
    ['a large nested object', JSON.stringify({ data: Object.fromEntries(Array.from({ length: 80_000 }, (_, i) => [`k${i}`, i])) })],
    ['a deeply nested value', `{"data":${'['.repeat(100_000)}${']'.repeat(100_000)}}`],
  ])('rejects %s', async (_name, body) => {
    const res = await http().post('/x509/hash-data').set('Content-Type', 'application/json').send(body).expect(400);
    expect(res.body).toEqual({ statusCode: 400, message: 'Property values must not be objects or arrays', error: 'Bad Request' });
  });

  it('strips built-in member names', async () => {
    const res = await http()
      .post('/x509/hash-data')
      .set('Content-Type', 'application/json')
      .send('{"data":"aGVsbG8=","constructor":"y","__proto__":{"a":1}}')
      .expect(201);
    expect(res.text).toBe(crypto.createHash('sha256').update('hello').digest('hex'));
  });

  it('rejects required fields nested under __proto__', async () => {
    const res = await http().post('/x509/hash-data').set('Content-Type', 'application/json').send('{"__proto__":{"data":"aGVsbG8="}}').expect(400);
    expect(res.body.message).toBe('Data is required');
  });
});
