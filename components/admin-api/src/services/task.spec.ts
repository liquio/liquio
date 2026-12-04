import { TaskService } from './task';
import { HttpRequest } from '../lib/http_request';
import { ErrorWithHttpStatusCode } from '../lib/errors';
import { resetAppContext, setAppContext } from '../lib/context';

describe('services/task unit access', () => {
  const HOST = 'http://task.local';
  const PORT = 3000;
  const mockTask = (status: number, body: any) => jest.spyOn(HttpRequest, 'send').mockResolvedValue({ response: { status }, body } as any);
  let service: TaskService;

  beforeEach(() => {
    setAppContext({
      config: { task: { server: HOST, port: PORT, token: 'token', timeout: 5000 } },
      log: { save: jest.fn() },
    });
    (TaskService as any).singleton = undefined;
    service = new TaskService();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(() => {
    resetAppContext();
  });

  it('passes task 409 status and message through on create', async () => {
    mockTask(409, { error: { message: 'Unit access already exists.' } });

    const error: any = await service.createUnitAccess({ unitId: 1 }).catch((e) => e);
    expect(error).toBeInstanceOf(ErrorWithHttpStatusCode);
    expect(error.httpStatusCode).toBe(409);
    expect(error.message).toBe('Unit access already exists.');
  });

  it('passes task 400 message verbatim on update', async () => {
    const message = 'Cannot add the personal key(1) to strict access.';
    mockTask(400, { error: { message } });

    const error: any = await service.updateUnitAccessById(5, { unitId: 1 }).catch((e) => e);
    expect(error).toBeInstanceOf(ErrorWithHttpStatusCode);
    expect(error.httpStatusCode).toBe(400);
    expect(error.message).toBe(message);
  });

  it('rejects with 500 when task answers 500 on get', async () => {
    mockTask(500, { error: { message: 'internal' } });

    const error: any = await service.getUnitAccess({ unit_id: 1 }).catch((e) => e);
    expect(error).toBeInstanceOf(ErrorWithHttpStatusCode);
    expect(error.httpStatusCode).toBe(500);
  });

  it('resolves data on task 200', async () => {
    mockTask(200, { data: { id: 3 } });

    await expect(service.createUnitAccess({ unitId: 1 })).resolves.toEqual({ id: 3 });
  });

  it('rejects with 404 when task answers 404 on delete', async () => {
    mockTask(404, {});

    const error: any = await service.deleteUnitAccessById(9).catch((e) => e);
    expect(error.httpStatusCode).toBe(404);
    expect(error.message).toBe('Task request failed.');
  });
});
