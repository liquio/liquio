import { setAppContext } from '../lib/context';
import { Validators } from './index';

describe('Validators', () => {
  const save = jest.fn();
  const validators = new Validators({});

  beforeEach(() => {
    setAppContext({ log: { save } });
    save.mockReset();
  });

  const handle = async (params: object) => {
    const req: any = { params, query: {}, body: {}, headers: {} };
    const res: any = { status: jest.fn().mockReturnThis(), send: jest.fn() };
    const next = jest.fn();
    await validators.getHandler('template', 'findById')!.run(req);
    validators.getValidationResultHandler()(req, res, next);
    return { res, next };
  };

  it('calls next on valid input', async () => {
    const { res, next } = await handle({ id: '1' });

    expect(next).toHaveBeenCalled();
    expect(res.send).not.toHaveBeenCalled();
  });

  it('responds 400 with details and without the received value', async () => {
    const { res, next } = await handle({ id: 'secret-value' });

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.send).toHaveBeenCalledWith({ error: { message: 'Invalid id.' }, details: [{ path: 'id', message: 'Invalid id.' }] });
    expect(JSON.stringify(save.mock.calls)).not.toContain('secret-value');
  });
});
