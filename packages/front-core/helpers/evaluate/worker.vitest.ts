import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

interface WorkerReply {
  commandId: string;
  result?: unknown;
  error?: string;
}

describe('evaluate worker', () => {
  let postMessage: ReturnType<typeof vi.fn>;

  const run = async (func: string, params: unknown[] = []): Promise<WorkerReply> => {
    window.dispatchEvent(new MessageEvent('message', { data: { commandId: 'cmd-1', func, params } }));
    await vi.waitFor(() => expect(postMessage).toHaveBeenCalledTimes(1));
    return postMessage.mock.calls[0][0] as WorkerReply;
  };

  beforeAll(async () => {
    await import('./worker');
  });

  beforeEach(() => {
    postMessage = vi.fn();
    vi.spyOn(window, 'postMessage').mockImplementation(postMessage as unknown as typeof window.postMessage);
  });

  it('runs an arrow function with the given params and replies with its command id', async () => {
    expect(await run('(a, b) => a + b', [1, 2])).toEqual({ commandId: 'cmd-1', result: 3 });
  });

  it('runs an arrow function with a block body', async () => {
    expect((await run('(a) => { return a.map((n) => n * 2); }', [[1, 2, 3]])).result).toEqual([2, 4, 6]);
  });

  it('runs a parenthesised function expression', async () => {
    expect((await run('(function (a) { return a * 2; })', [21])).result).toBe(42);
  });

  it('runs optional chaining and nullish coalescing', async () => {
    expect((await run('(a) => a?.b?.c ?? "fallback"', [{ b: null }])).result).toBe('fallback');
  });

  it('exposes moment to the evaluated source', async () => {
    expect((await run('() => typeof moment')).result).toBe('function');
  });

  it('exposes helpers to the evaluated source', async () => {
    expect((await run('() => typeof helpers')).result).toBe('object');
  });

  it('returns a plain JSON copy of the result', async () => {
    const { result } = await run('() => ({ date: new Date(0), skipped: undefined, nested: { n: 1 } })');

    expect(result).toEqual({ date: '1970-01-01T00:00:00.000Z', nested: { n: 1 } });
  });

  it('returns falsy results as they are', async () => {
    expect((await run('() => 0')).result).toBe(0);
  });

  it('replies with the error message when the source has a syntax error', async () => {
    const reply = await run('(a, b) => a +');

    expect(reply.commandId).toBe('cmd-1');
    expect(reply.error).toMatch(/Unexpected token/);
    expect(reply).not.toHaveProperty('result');
  });

  it('replies with the error message when the source uses JSX', async () => {
    expect((await run('() => <div />')).error).toMatch(/jsx/i);
  });

  it('replies with the error message when the evaluated function throws', async () => {
    expect((await run('() => { throw new Error("boom"); }')).error).toBe('boom');
  });
});
