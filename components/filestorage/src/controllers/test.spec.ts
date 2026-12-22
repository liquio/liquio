import { TestController } from './test';
import { setAppContext } from '../lib/context';
import { TestValidator } from '../validators/test';

const mockGetMetadata = jest.fn();
jest.mock('../providers/openstack', () => ({
  OpenStack: jest.fn().mockImplementation(() => ({ getMetadata: mockGetMetadata })),
}));
jest.mock('../lib/preview', () => ({ Preview: jest.fn().mockImplementation(() => ({})) }));

describe('TestController.checkOpenstackProvider', () => {
  let res: any;

  const build = (providers: any) => {
    TestController.singleton = undefined as any;
    return new TestController({ providers });
  };

  beforeEach(() => {
    setAppContext({ log: { save: jest.fn() } });
    mockGetMetadata.mockReset();
    res = { status: jest.fn().mockReturnThis(), send: jest.fn() };
  });

  it('should return 404 when OpenStack is not the active provider', async () => {
    const controller = build({ activeProvider: 'minio', list: { openstack: { container: 'c' } } });
    await controller.checkOpenstackProvider({ query: {} }, res);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(mockGetMetadata).not.toHaveBeenCalled();
  });

  it('should return 404 when OpenStack config is absent', async () => {
    const controller = build({ activeProvider: 'openstack', list: {} });
    await controller.checkOpenstackProvider({ query: {} }, res);
    expect(res.status).toHaveBeenCalledWith(404);
  });

  it('should not leak upstream error text on failure', async () => {
    mockGetMetadata.mockRejectedValue(new Error('secret upstream https://internal.host failure'));
    const controller = build({ activeProvider: 'openstack', list: { openstack: { container: 'c' } } });
    await controller.checkOpenstackProvider({ query: {} }, res);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(JSON.stringify(res.send.mock.calls)).not.toContain('secret upstream');
  });

  it.each(['true', 'false'])('passes count_object=%s to the provider', async (countObject) => {
    mockGetMetadata.mockResolvedValue({});
    const controller = build({ activeProvider: 'openstack', list: { openstack: { container: 'c' } } });
    const req = { params: {}, body: {}, headers: {}, query: { count_object: countObject } };
    await new TestValidator({}).checkOpenstackProvider().run(req);
    await controller.checkOpenstackProvider(req, res);
    expect(mockGetMetadata).toHaveBeenCalledWith('c', countObject);
  });
});
