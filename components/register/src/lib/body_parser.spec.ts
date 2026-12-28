import express from 'express';
import supertest from 'supertest';

jest.mock('@liquio/back-core', () => ({ getTraceId: () => 'store-trace' }));

import { createBodyParserMiddleware, isBulkRoute } from './body_parser';
import { resetAppContext, setAppContext } from './context';

const TOKEN = 'Basic dGVzdDp0ZXN0';

const makeApp = () => {
  const app = express();
  app.use(createBodyParserMiddleware({ defaultLimit: '1kb', bulkLimit: '10kb', tokens: [TOKEN] }));
  app.use((req, res) => res.json({ size: JSON.stringify(req.body || {}).length }));
  return app;
};

const payload = (chars: number) => ({ data: 'x'.repeat(chars) });

describe('createBodyParserMiddleware (RG-25)', () => {
  it('rejects an oversized body on an ordinary route with 413', async () => {
    const response = await supertest(makeApp()).post('/records').set('Authorization', TOKEN).send(payload(5000));
    expect(response.status).toBe(413);
  });

  it('accepts a body above the default limit on an authenticated bulk route', async () => {
    const response = await supertest(makeApp()).post('/records/bulk').set('Authorization', TOKEN).send(payload(5000));
    expect(response.status).toBe(200);
  });

  it('accepts the legacy `token` header on a bulk route', async () => {
    const response = await supertest(makeApp()).post('/registers/import').set('token', TOKEN).send(payload(5000));
    expect(response.status).toBe(200);
  });

  it('rejects an unauthenticated bulk request with 401 without parsing the body', async () => {
    const response = await supertest(makeApp()).post('/records/bulk').send(payload(5000));
    expect(response.status).toBe(401);
  });

  it('rejects a bulk request with a wrong token with 401', async () => {
    const response = await supertest(makeApp()).post('/import/start').set('Authorization', 'Basic aW52YWxpZDppbnZhbGlk').send(payload(5000));
    expect(response.status).toBe(401);
  });

  it('still enforces the bulk limit for authenticated callers', async () => {
    const response = await supertest(makeApp()).post('/records/bulk').set('Authorization', TOKEN).send(payload(20000));
    expect(response.status).toBe(413);
  });

  describe('malformed JSON', () => {
    const save = jest.fn();

    beforeEach(() => {
      save.mockReset();
      setAppContext({ log: { save } });
    });

    afterEach(() => resetAppContext());

    const makeTracedApp = () => {
      const app = express();
      app.use((req: express.Request & { traceId?: string }, _res, next) => {
        req.traceId = 'trace-1';
        next();
      });
      app.use(makeApp());
      return app;
    };

    const send = (path: string, body: string, app = makeTracedApp()) =>
      supertest(app).post(path).set('Authorization', TOKEN).set('Content-Type', 'application/json').send(body);

    it.each([
      ['/records', '{"secret": oops'],
      ['/records', 'topsecretvalue'],
      ['/records/bulk', `{"a":"${'x'.repeat(100)}","b": topsecretvalue,"c":"${'y'.repeat(100)}"}`],
    ])('answers generically and logs one safe entry (%s)', async (path, body) => {
      const response = await send(path, body);

      expect(response.status).toBe(400);
      expect(response.body).toEqual({ error: { message: 'Invalid JSON body', code: 400 } });
      expect(save.mock.calls).toStrictEqual([['error', { message: 'Invalid JSON body', status: 400, traceId: 'trace-1' }, 'error']]);
      expect(JSON.stringify(save.mock.calls)).not.toMatch(/oops|secret|xxx|Unexpected token|is not valid JSON/);
    });

    it('takes the trace id from the async storage when the request has none', async () => {
      await send('/records', 'topsecretvalue', makeApp());

      expect(save).toHaveBeenCalledWith('error', { message: 'Invalid JSON body', status: 400, traceId: 'store-trace' }, 'error');
    });

    it('rejects a bulk request without a token with 401 and logs nothing', async () => {
      const response = await supertest(makeTracedApp()).post('/records/bulk').set('Content-Type', 'application/json').send('topsecretvalue');

      expect(response.status).toBe(401);
      expect(save).not.toHaveBeenCalled();
    });

    it('keeps the 413 answer and logs nothing for an oversized body', async () => {
      const response = await send('/records', JSON.stringify(payload(5000)));

      expect(response.status).toBe(413);
      expect(response.body).toEqual({ error: { message: 'request entity too large', code: 413 } });
      expect(save).not.toHaveBeenCalled();
    });

    it('still parses a valid body', async () => {
      const response = await send('/records', JSON.stringify(payload(10)));

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ size: JSON.stringify(payload(10)).length });
    });
  });

  it('matches only the bulk routes', () => {
    expect(isBulkRoute('POST', '/records/bulk')).toBe(true);
    expect(isBulkRoute('POST', '/records/bulk-by-person')).toBe(true);
    expect(isBulkRoute('POST', '/registers/import')).toBe(true);
    expect(isBulkRoute('POST', '/import/start')).toBe(true);
    expect(isBulkRoute('POST', '/records')).toBe(false);
    expect(isBulkRoute('POST', '/records/filter')).toBe(false);
    expect(isBulkRoute('GET', '/records/bulk')).toBe(false);
  });
});
