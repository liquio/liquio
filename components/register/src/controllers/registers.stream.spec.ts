import http from 'node:http';
import { AddressInfo } from 'node:net';

import express from 'express';

import RegistersController from './registers';
import { Request, Response } from '../router';
import { END_SEPARATOR, RECORD_SEPARATOR, REGISTER_SEPARATOR } from '../lib/register_stream_format';
import { projectRecordsForExport } from '../lib/export_access';

jest.mock('express-validator', () => ({
  matchedData: (req, options) => Object.assign({}, ...options.locations.map((location) => req[location] || {})),
}));
jest.mock('../lib/export_access', () => ({
  ...jest.requireActual('../lib/export_access'),
  projectRecordsForExport: jest.fn(),
}));

// The database answers on a later turn of the event loop, so the bytes written before it are already sent.
const later = <T>(value: () => T) => new Promise<T>((resolve, reject) => setImmediate(() => Promise.resolve().then(value).then(resolve, reject)));

type RecordsQuery = { filter: { key_id: number } };

const setup = (trusted: boolean) => {
  const save = jest.fn();
  const getRecords = jest.fn(({ filter }: RecordsQuery) => later(() => ({ data: [{ id: `r-${filter.key_id}` }] })));
  const controller: RegistersController = Object.create(RegistersController.prototype);
  Object.assign(controller, {
    config: { auth: { trustedCallers: trusted ? ['reader'] : [] } },
    log: { save },
    registerModel: { findById: jest.fn().mockResolvedValue({ data: { id: 1, name: 'reg' } }) },
    keyModel: {
      getAll: jest.fn().mockResolvedValue({
        data: [
          { id: 10, accessMode: 'full' },
          { id: 20, accessMode: 'full' },
        ],
        meta: { count: 2 },
      }),
    },
    recordModel: { getAll: getRecords },
  });
  return { controller, getRecords, save };
};

/** Calls the export over HTTP and tells whether the answer was complete. */
const download = async (controller: RegistersController): Promise<{ body: string; complete: boolean }> => {
  const app = express();
  app.get('/', (req: Request, res: Response) => {
    Object.assign(req, { auth: { user: 'reader' } });
    Object.defineProperty(req, 'query', { value: { with_data: true } });
    Object.assign(req.params, { id: 1 });
    return controller.streamExport(req, res);
  });
  const server = app.listen(0);
  try {
    return await new Promise((resolve, reject) => {
      const { port } = server.address() as AddressInfo;
      http
        .get(`http://127.0.0.1:${port}/`, { agent: false }, (res) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => (body += chunk));
          res.on('error', () => undefined);
          res.on('close', () => resolve({ body, complete: res.complete }));
        })
        .on('error', reject);
    });
  } finally {
    server.close();
  }
};

describe('RegistersController.streamExport', () => {
  const unhandled = jest.fn();

  beforeAll(() => process.on('unhandledRejection', unhandled));
  afterAll(() => process.off('unhandledRejection', unhandled));
  beforeEach(() => jest.clearAllMocks());

  const expectCutOff = async ({ controller, save }: ReturnType<typeof setup>, message: string) => {
    const { body, complete } = await download(controller);
    expect(complete).toBe(false);
    expect(body).toContain(REGISTER_SEPARATOR);
    expect(body).toContain(`${RECORD_SEPARATOR}{"id":"r-10"}`);
    expect(body).not.toContain(END_SEPARATOR);
    expect(save.mock.calls).toEqual([['export-register-records-error', { error: message }]]);
    expect(unhandled).not.toHaveBeenCalled();
  };

  it('closes the connection without the end mark when reading records of the second key fails', async () => {
    const context = setup(true);
    context.getRecords.mockImplementation(({ filter }) =>
      later(() => {
        if (filter.key_id === 20) throw new Error('db is down');
        return { data: [{ id: 'r-10' }] };
      }),
    );
    await expectCutOff(context, 'db is down');
  });

  it('closes the connection without the end mark when the projection of records fails', async () => {
    jest
      .mocked(projectRecordsForExport)
      .mockImplementationOnce((records) => records)
      .mockImplementationOnce(() => {
        throw new Error('bad schema');
      });
    await expectCutOff(setup(false), 'bad schema');
  });
});
