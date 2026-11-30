import { loadConfig } from '../config';
import { ClientModel } from './client.model';

jest.mock('./base_model', () => ({
  BaseModel: class {
    entity: any;
    constructor(public sequelize: any) {}
  },
  DataTypes: new Proxy({}, { get: () => Object.assign(() => ({}), { STRING: 'STRING' }) }),
}));
jest.mock('../config', () => ({ loadConfig: jest.fn() }));
jest.mock('@liquio/back-core', () => {
  const instance = { save: jest.fn() };
  return { Log: { getInstance: () => instance } };
});

const { Log } = jest.requireMock('@liquio/back-core');
const save: jest.Mock = Log.getInstance().save;

const CLIENT_ID = 'liquio-portal';

describe('ClientModel.init', () => {
  let model: ClientModel;
  let entity: { findOrCreate: jest.Mock; update: jest.Mock };

  const setup = (defaults: Record<string, any>, row?: Record<string, any>, secretKey = ['service-key']) => {
    (loadConfig as jest.Mock).mockReturnValue({ oauth: { secret_key: secretKey, defaults: { client_id: CLIENT_ID, ...defaults } } });
    entity.findOrCreate.mockResolvedValue(row ? [{ dataValues: { ...row } }, false] : [{ dataValues: {} }, true]);
  };

  const assertNoLoggingLeaks = () => {
    expect(entity.findOrCreate.mock.calls[0][0].logging).toBe(false);
    for (const call of entity.update.mock.calls) expect(call[1]).toMatchObject({ logging: false });
    const everything = JSON.stringify([entity.findOrCreate.mock.calls, entity.update.mock.calls]);
    expect(everything).not.toContain('service-key');
    expect(JSON.stringify(save.mock.calls)).not.toMatch(/portal-secret|service-key/);
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (ClientModel as any).isVerified = false;
    model = Object.create(ClientModel.prototype);
    entity = { findOrCreate: jest.fn(), update: jest.fn().mockResolvedValue([1]) };
    (model as any).entity = entity;
  });

  it('seeds a confidential row with the portal secret', async () => {
    setup({ client_secret: 'portal-secret' });
    await model.init();

    expect(entity.findOrCreate.mock.calls[0][0].defaults).toMatchObject({ need_secret: true, secret: 'portal-secret' });
    expect(save).not.toHaveBeenCalled();
    assertNoLoggingLeaks();
  });

  it('seeds a public row and logs when there is no portal secret', async () => {
    setup({});
    await model.init();

    expect(entity.findOrCreate.mock.calls[0][0].defaults).toMatchObject({ need_secret: false, secret: null });
    expect(save).toHaveBeenCalledWith('default-client-not-made-confidential', { clientId: CLIENT_ID, reason: 'secret-not-configured' }, 'error');
    assertNoLoggingLeaks();
  });

  it('seeds a public row when the portal secret is a service key', async () => {
    setup({ client_secret: 'service-key' });
    await model.init();

    expect(entity.findOrCreate.mock.calls[0][0].defaults).toMatchObject({ need_secret: false, secret: null });
    expect(save).toHaveBeenCalledWith('default-client-not-made-confidential', { clientId: CLIENT_ID, reason: 'secret-is-service-key' }, 'error');
  });

  it('syncs the secret then flips an old public row when the key is true', async () => {
    setup({ client_secret: 'portal-secret', need_secret: true }, { need_secret: false, secret: 'service-key' });
    await model.init();

    expect(entity.update.mock.calls.map((c) => c[0])).toEqual([{ secret: 'portal-secret' }, { need_secret: true }]);
    expect(save).toHaveBeenCalledWith('default-client-secret-updated', { clientId: CLIENT_ID }, 'info');
    expect(save).toHaveBeenCalledWith('default-client-need-secret-updated', { clientId: CLIENT_ID, needSecret: true }, 'warning');
    expect(JSON.stringify(entity.update.mock.calls)).not.toContain('service-key');
    assertNoLoggingLeaks();
  });

  it('only flips a public row that already holds the portal secret', async () => {
    setup({ client_secret: 'portal-secret', need_secret: true }, { need_secret: false, secret: 'portal-secret' });
    await model.init();

    expect(entity.update.mock.calls.map((c) => c[0])).toEqual([{ need_secret: true }]);
  });

  it('syncs the secret without flipping when the key is absent', async () => {
    setup({ client_secret: 'portal-secret' }, { need_secret: false, secret: 'service-key' });
    await model.init();

    expect(entity.update.mock.calls.map((c) => c[0])).toEqual([{ secret: 'portal-secret' }]);
    assertNoLoggingLeaks();
  });

  it('does not flip and fails loudly when the sync write rejects', async () => {
    setup({ client_secret: 'portal-secret', need_secret: true }, { need_secret: false, secret: 'old' });
    entity.update.mockRejectedValueOnce(new Error('db down'));

    await expect(model.init()).rejects.toThrow('db down');
    expect(entity.update).toHaveBeenCalledTimes(1);
  });

  it('does not touch a public row when the key is true and there is no portal secret', async () => {
    setup({ need_secret: true }, { need_secret: false, secret: 'service-key' });
    await model.init();

    expect(entity.update).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledWith('default-client-not-made-confidential', { clientId: CLIENT_ID, reason: 'secret-not-configured' }, 'error');
  });

  it('does not touch a public row when the portal secret is a service key', async () => {
    setup({ need_secret: true, client_secret: 'service-key' }, { need_secret: false, secret: 'service-key' });
    await model.init();

    expect(entity.update).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledWith('default-client-not-made-confidential', { clientId: CLIENT_ID, reason: 'secret-is-service-key' }, 'error');
  });

  it('never rotates the secret of a confidential row and logs the drift', async () => {
    setup({ client_secret: 'portal-secret', need_secret: true }, { need_secret: true, secret: 'other' });
    await model.init();

    expect(entity.update).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledWith('default-client-secret-mismatch', { clientId: CLIENT_ID, reason: 'secret-mismatch' }, 'error');
    assertNoLoggingLeaks();
  });

  it('flips a confidential row to public when the key is false, leaving the secret', async () => {
    setup({ client_secret: 'portal-secret', need_secret: false }, { need_secret: true, secret: 'portal-secret' });
    await model.init();

    expect(entity.update.mock.calls.map((c) => c[0])).toEqual([{ need_secret: false }]);
    assertNoLoggingLeaks();
  });
});
