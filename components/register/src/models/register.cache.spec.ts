import RegisterModel from './register';
import { RedisClient } from '../lib/redis_client';
import { getLog } from '../lib/context';

jest.mock('../lib/context', () => ({ getConfig: jest.fn(), getLog: jest.fn() }));

interface Row {
  id: number;
  name?: string;
}

describe('RegisterModel cache invalidation', () => {
  const store = new Map<string, unknown>();
  const deleteMany = jest.fn(async (pattern: unknown[]) => {
    const prefix = pattern.slice(0, -1).join(':');
    [...store.keys()].filter((k) => k.startsWith(prefix)).forEach((k) => store.delete(k));
  });
  const fakeRedis = Object.assign(Object.create(RedisClient.prototype) as RedisClient, {
    deleteMany,
    delete: jest.fn(async (key: unknown[]) => {
      store.delete(key.join(':'));
    }),
  });
  const logSave = jest.fn();

  const buildModel = () => {
    const rows = new Map<number, Row>();
    const model: RegisterModel = Object.create(RegisterModel.prototype);
    Reflect.set(model, 'cacheTtl', {});
    Reflect.set(model, 'model', {
      findByPk: jest.fn(async (id: number) => rows.get(id) ?? null),
      create: jest.fn(async (raw: Row) => {
        rows.set(raw.id, raw);
        return raw;
      }),
      update: jest.fn(async (raw: Partial<Row>, { where }: { where: { id: number } }) => {
        rows.set(where.id, { ...rows.get(where.id), ...raw });
        return [1, [rows.get(where.id)]];
      }),
      destroy: jest.fn(async ({ where }: { where: { id: number } }) => (rows.delete(where.id) ? 1 : 0)),
    });
    return model;
  };

  beforeEach(() => {
    store.clear();
    (getLog as jest.Mock).mockReturnValue({ save: logSave });
    jest.spyOn(RedisClient, 'getInstance').mockReturnValue(fakeRedis);
    jest.spyOn(RedisClient, 'getOrSet').mockImplementation(async (key: string | unknown[], fn: () => Promise<unknown>) => {
      const k = Array.isArray(key) ? key.filter((p) => p !== undefined).join(':') : key;
      if (store.has(k)) return { data: store.get(k), isFromCache: true };
      const data = await fn();
      store.set(k, data);
      return { data, isFromCache: false };
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    logSave.mockClear();
  });

  it('finds a register right after create even if a missing lookup was cached before', async () => {
    const model = buildModel();
    expect(await model.findById(7)).toBeUndefined();
    await model.create({ id: 7, name: 'k' } as Parameters<RegisterModel['create']>[0]);
    expect((await model.findById(7))?.data.id).toBe(7);
  });

  it('serves the updated key right after update', async () => {
    const model = buildModel();
    await model.create({ id: 8, name: 'old' } as Parameters<RegisterModel['create']>[0]);
    await model.findById(8);
    await model.update(8, { name: 'new' } as Parameters<RegisterModel['update']>[1]);
    expect((await model.findById(8))?.data.name).toBe('new');
  });

  it('reports a register as missing right after delete', async () => {
    const model = buildModel();
    await model.create({ id: 9, name: 'k' } as Parameters<RegisterModel['create']>[0]);
    await model.findById(9);
    await model.delete(9);
    expect(await model.findById(9)).toBeUndefined();
  });

  it('skips invalidation when redis is not initialized', async () => {
    jest.spyOn(RedisClient, 'getInstance').mockReturnValue(undefined);
    await expect(buildModel().create({ id: 10, name: 'k' } as Parameters<RegisterModel['create']>[0])).resolves.toBeDefined();
  });

  it('does not reject create, update or delete when invalidation fails, and logs it', async () => {
    deleteMany.mockRejectedValue(new Error('redis down'));
    const model = buildModel();
    await expect(model.create({ id: 11, name: 'k' } as Parameters<RegisterModel['create']>[0])).resolves.toBeDefined();
    await expect(model.update(11, { name: 'n' } as Parameters<RegisterModel['update']>[1])).resolves.toBeDefined();
    await expect(model.delete(11)).resolves.toEqual({ data: 1 });
    expect(logSave).toHaveBeenCalledWith('register-cache-invalidation-error', expect.objectContaining({ error: 'redis down' }), 'error');
    deleteMany.mockReset();
  });
});
