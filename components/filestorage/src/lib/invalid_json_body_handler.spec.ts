import express, { NextFunction, Request, Response } from 'express';
import supertest from 'supertest';

import { resetAppContext, setAppContext } from './context';
import { HttpRequest } from './http_request';
import { handleInvalidJsonBody } from './invalid_json_body_handler';

describe('handleInvalidJsonBody', () => {
  const save = jest.fn();

  const app = express();
  // Express's default handler prints errors to stderr outside the test environment.
  app.set('env', 'test');
  HttpRequest.parseBodyJson(app, '100b');
  app.use(handleInvalidJsonBody);
  app.post('/', (_req: Request, res: Response) => {
    res.send({});
  });
  app.get('/failure', (_req: Request, _res: Response, next: NextFunction) => {
    next(new Error('boom'));
  });

  beforeAll(() => setAppContext({ log: { save } }));
  afterAll(() => resetAppContext());
  beforeEach(() => save.mockClear());

  it.each([
    [
      'an oversized body',
      413,
      () =>
        supertest(app)
          .post('/')
          .send({ value: 'a'.repeat(200) }),
    ],
    ['an unsupported charset', 415, () => supertest(app).post('/').set('Content-Type', 'application/json; charset=latin1').send('{}')],
    ['an unhandled error', 500, () => supertest(app).get('/failure')],
  ])('leaves %s to the default handler', async (_name, status, send) => {
    const response = await send();

    expect(response.status).toBe(status);
    expect(response.headers['content-type']).toContain('text/html');
    expect(save).not.toHaveBeenCalled();
  });
});
