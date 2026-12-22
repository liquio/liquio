const logSave = jest.fn();
jest.mock('../lib/context', () => ({ getLog: () => ({ save: logSave }) }));

const provider = { open: jest.fn(), getTemplate: jest.fn() };
jest.mock('../lib/link_providers', () =>
  jest.fn().mockImplementation(function (this: any) {
    this.list = { simple: provider };
  }),
);
jest.mock('../lib/link_generator', () =>
  jest.fn().mockImplementation(function (this: any) {
    this.defineDataByLink = jest.fn(async () => ({ type: 'simple', options: { url: 'http://example.com' } }));
  }),
);
const templateModel = { create: jest.fn(async (b) => b), update: jest.fn(async (_i, b) => b) };
jest.mock('../models/template', () =>
  jest.fn().mockImplementation(function () {
    return templateModel;
  }),
);
jest.mock('../lib/qr', () => jest.fn());
jest.mock('../lib/file_converter', () => jest.fn());

import { LinkNotFoundError } from '../lib/errors';
import { LinkValidator } from '../validators/link';
import { TemplateValidator } from '../validators/template';
import LinkController from './link';

const validated = async (schema: ReturnType<LinkValidator['open']>, input: { params?: object; query?: object; body?: object }) => {
  const req = { params: {}, query: {}, body: {}, headers: {}, ...input };
  await schema.run(req);
  return req;
};
const linkRequest = (query: object = {}) => validated(new LinkValidator({}).open(), { params: { hash: 'h' }, query });

const createRes = (headersSent = false) => ({
  headersSent,
  status: jest.fn().mockReturnThis(),
  send: jest.fn().mockReturnThis(),
  set: jest.fn().mockReturnThis(),
  setHeader: jest.fn().mockReturnThis(),
  json: jest.fn().mockReturnThis(),
  end: jest.fn().mockReturnThis(),
});

describe('LinkController', () => {
  let controller: any;

  beforeEach(() => {
    delete (LinkController as any).singleton;
    jest.clearAllMocks();
    controller = new LinkController({});
  });

  describe('open', () => {
    it('should answer with a handled 500 when provider open rejects', async () => {
      provider.open.mockRejectedValueOnce(new Error('boom'));
      const res = createRes();

      await controller.open(await linkRequest(), res);

      expect(res.status).toHaveBeenCalledWith(500);
    });

    it('should not write a second response when headers are already sent', async () => {
      provider.open.mockRejectedValueOnce(new Error('boom'));
      const res = createRes(true);

      await controller.open(await linkRequest(), res);

      expect(res.status).not.toHaveBeenCalled();
    });
  });

  describe('open with convert', () => {
    it.each([false, true])('should send nosniff and sandbox CSP on the converted stream (showInBrowser=%s)', async (show) => {
      const pipe = jest.fn().mockReturnValue({ on: jest.fn() });
      const converted = { on: jest.fn().mockReturnValue({ pipe }) };
      controller.fileConverter = { convertByStream: jest.fn().mockResolvedValue(converted) };
      provider.getFileStream = jest.fn().mockResolvedValue({});
      const res = createRes();

      await controller.open(await linkRequest({ convert: 'true', source_format: 'docx', target_format: 'pdf', show_in_browser: String(show) }), res);

      expect(res.setHeader).toHaveBeenCalledWith('X-Content-Type-Options', 'nosniff');
      expect(res.setHeader).toHaveBeenCalledWith('Content-Security-Policy', "sandbox; default-src 'none'");
      expect(pipe).toHaveBeenCalledWith(res);
    });
  });

  describe('getTemplate', () => {
    it('should answer with a handled 500 when provider getTemplate rejects', async () => {
      provider.getTemplate.mockRejectedValueOnce(new Error('boom'));
      const res = createRes();

      await controller.getTemplate(await linkRequest(), res);

      expect(res.status).toHaveBeenCalledWith(500);
    });
  });

  describe.each(['open', 'getTemplate'])('%s with an unresolved link', (method) => {
    it.each([
      [new LinkNotFoundError('Data to decrypt not found.'), 404],
      [new Error('connection lost'), 500],
    ])('answers Wrong URL for %p with %i', async (error, status) => {
      controller.linkGenerator.defineDataByLink.mockRejectedValueOnce(error);
      const res = createRes();

      await controller[method](await linkRequest(), res);

      expect(res.status).toHaveBeenCalledWith(status);
      expect(res.send).toHaveBeenCalledWith({ error: { message: 'Wrong URL.' } });
    });
  });

  describe('createTemplate / updateTemplate', () => {
    it('passes only validated fields to the model', async () => {
      const validator = new TemplateValidator({});
      const body = { name: 'n', method: 'm', jsonMap: { a: 'b' }, extra: 1 };
      const createReq = await validated(validator.create(), { body });
      const updateReq = await validated(validator.update(), { params: { id: '1' }, body });

      await controller.createTemplate(createReq, createRes());
      await controller.updateTemplate(updateReq, createRes());

      expect(templateModel.create).toHaveBeenCalledWith({ name: 'n', method: 'm', jsonMap: { a: 'b' } });
      expect(templateModel.update).toHaveBeenCalledWith(1, { name: 'n', method: 'm', jsonMap: { a: 'b' } });
    });
  });
});

describe('Controller.responseError', () => {
  it('should not send the text of an unmarked Error to the client', () => {
    delete (LinkController as any).singleton;
    const controller: any = new LinkController({});
    const res = createRes();

    controller.responseError(res, new Error('connect ECONNREFUSED 10.0.0.5:5432'));

    expect(res.status).toHaveBeenCalledWith(500);
    expect(JSON.stringify(res.send.mock.calls[0][0])).not.toContain('ECONNREFUSED');
    expect(logSave).toHaveBeenCalledWith('response-error-hidden', expect.objectContaining({ message: 'connect ECONNREFUSED 10.0.0.5:5432' }));
  });

  it('should keep intentional string messages', () => {
    const controller: any = new LinkController({});
    const res = createRes();

    controller.responseError(res, 'Provider error.');

    expect(res.send).toHaveBeenCalledWith({ error: { message: 'Provider error.' } });
  });
});
