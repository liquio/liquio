import { inspect } from 'node:util';

import { TestApp, TEST_AUTH_HEADER } from './test-app';

const LONG_BODY = `{"note":"${'a'.repeat(120)}","secret": zzqunquoted,"tail":"${'b'.repeat(80)}"}`;

describe('Request body errors', () => {
  const ctx = TestApp.use();

  const post = (body: string, contentType = 'application/json') =>
    ctx.app.request().post('/template').set('Authorization', TEST_AUTH_HEADER).set('Content-Type', contentType).send(body);

  // Log entries saved while `act` runs.
  const capture = async (act: () => PromiseLike<any>) => {
    const log: any = ctx.app.log;
    const start = log.getLogs().length;
    const res = await act();
    const entries: any[][] = log.getLogs().slice(start);
    return { res, entries, errors: entries.filter(([type]) => type === 'server-uncaught-exception') };
  };

  describe.each([
    ['an unquoted value', '{"secret": oops', ['secret', 'oops']],
    ['a bare word', 'topsecretvalue', ['topsecret', 'secretvalue']],
    ['a long body with an unquoted value', LONG_BODY, ['secret', 'zzq', 'aaaaaaaa', 'bbbbbbbb']],
  ])('malformed JSON with %s', (_name, body, fragments) => {
    const forbidden = [...fragments, 'Unexpected token', 'is not valid JSON'];

    it('answers the generic text without any part of the body', async () => {
      const res = await post(body).expect(400);

      expect(res.body).toEqual({ error: 'Invalid JSON body' });
      for (const text of forbidden) expect(res.text).not.toContain(text);
    });

    it('logs one entry with the generic text and no part of the body', async () => {
      const { entries, errors } = await capture(() => post(body).set('x-trace-id', 'trace-invalid-json'));

      expect(errors).toEqual([['server-uncaught-exception', { message: 'Invalid JSON body', status: 400, traceId: 'trace-invalid-json' }, 'error']]);
      const output = inspect(entries, { depth: null, maxStringLength: null, maxArrayLength: null });
      for (const text of forbidden) expect(output).not.toContain(text);
    });
  });

  it('logs the generated trace ID when the request has none', async () => {
    const { res, errors } = await capture(() => post('{bad'));

    expect(res.headers['x-trace-id']).toBeTruthy();
    expect(errors[0][1].traceId).toBe(res.headers['x-trace-id']);
  });

  it.each([
    ['a body over the limit', `{"text":"${'a'.repeat(110 * 1024)}"}`, 'application/json', 413, 'request entity too large'],
    ['an unsupported charset', '{}', 'application/json; charset=latin1', 415, 'unsupported charset "LATIN1"'],
  ])('keeps the answer and log entry for %s', async (_name, body, contentType, status, error) => {
    const { res, errors } = await capture(() => post(body, contentType));

    expect(res.status).toBe(status);
    expect(res.body).toEqual({ error: 'Internal server error' });
    expect(errors).toEqual([['server-uncaught-exception', { error, stack: expect.any(String), method: 'POST', url: '/template' }, 'error']]);
  });

  it('still parses a valid JSON body', async () => {
    const res = await post(JSON.stringify({ type: 'sms', text: 'valid json', title: 'Valid' })).expect(200);

    expect(res.body.template_id).toBeDefined();
  });
});
