import { UnitAccessController } from './unit_access';

jest.mock('../models/unit_access', () => ({ UnitAccessModel: jest.fn() }));

describe('UnitAccessController', () => {
  let controller: UnitAccessController;
  let responseData: jest.SpyInstance;
  let responseError: jest.SpyInstance;
  let model: Record<string, jest.Mock>;

  beforeEach(() => {
    controller = Object.create(UnitAccessController.prototype);
    model = { create: jest.fn(), update: jest.fn(), getAll: jest.fn(), findById: jest.fn(), deleteById: jest.fn() };
    (controller as any).unitAccessModel = model;
    responseData = jest.spyOn(controller, 'responseData').mockImplementation(() => undefined as any);
    responseError = jest.spyOn(controller, 'responseError').mockImplementation(() => undefined as any);
  });

  const uniqueError = () => Object.assign(new Error('Validation error'), { name: 'SequelizeUniqueConstraintError' });
  const req = { body: { unitId: 1, type: 'x', data: {} }, params: { id: '1' }, query: {} };

  it('responds once with 409 when create hits a unique constraint', async () => {
    model.create.mockRejectedValue(uniqueError());
    await controller.create(req, {});
    expect(responseError).toHaveBeenCalledTimes(1);
    expect(responseError).toHaveBeenCalledWith({}, 'Unit access already exists.', 409);
    expect(responseData).not.toHaveBeenCalled();
  });

  it('responds once with 409 when update hits a unique constraint', async () => {
    model.update.mockRejectedValue(uniqueError());
    await controller.update(req, {});
    expect(responseError).toHaveBeenCalledTimes(1);
    expect(responseError.mock.calls[0][2]).toBe(409);
    expect(responseData).not.toHaveBeenCalled();
  });

  it.each([
    ['getAll', 'getAll'],
    ['findById', 'findById'],
    ['create', 'create'],
    ['update', 'update'],
    ['delete', 'deleteById'],
  ])('%s sends only the error on other failures', async (method, modelMethod) => {
    const error = new Error('boom');
    model[modelMethod].mockRejectedValue(error);
    await (controller as any)[method](req, {});
    expect(responseError).toHaveBeenCalledTimes(1);
    expect(responseError).toHaveBeenCalledWith({}, error);
    expect(responseData).not.toHaveBeenCalled();
  });
});
