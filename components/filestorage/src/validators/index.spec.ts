import { setAppContext } from '../lib/context';
import { Validators } from './index';

describe('Validators', () => {
  const save = jest.fn();
  const validators = new Validators({});

  beforeEach(() => {
    setAppContext({ log: { save } });
    save.mockReset();
  });

  const run = async (query: object, message?: string) => {
    const req: any = { params: {}, query, body: {}, headers: {} };
    const res: any = { status: jest.fn().mockReturnThis(), send: jest.fn() };
    const next = jest.fn();
    for (const chain of validators.getHandler('containers', 'getAll')!) {
      await chain.run(req);
    }
    validators.getValidationResultHandler(message)(req, res, next);
    return { res, next };
  };

  it('calls next on valid input', async () => {
    const { res, next } = await run({ offset: '1' });

    expect(next).toHaveBeenCalled();
    expect(res.send).not.toHaveBeenCalled();
  });

  it('responds 400 with the first message and one detail per field', async () => {
    const { res, next } = await run({ offset: 'secret-value', limit: 'x' });

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.send.mock.calls[0][0]).toMatchObject({
      error: { message: 'Invalid offset.' },
      details: [
        { path: 'offset', message: 'Invalid offset.' },
        { path: 'limit', message: 'Invalid limit.' },
      ],
    });
    expect(JSON.stringify([res.send.mock.calls, save.mock.calls])).not.toContain('secret-value');
  });

  it('replaces the top-level message when given', async () => {
    const { res } = await run({ offset: 'x' }, 'Can not delete.');

    expect(res.send.mock.calls[0][0].error.message).toBe('Can not delete.');
  });
});
