import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

import express from 'express';

import RegistersController from './registers';
import { Request, Response } from '../router';
import { END_SEPARATOR, RECORD_SEPARATOR, REGISTER_SEPARATOR, formatEndMark } from '../lib/register_stream_format';
import { projectRecordsForExport } from '../lib/export_access';
import { receiveImportUpload } from '../lib/import_upload';
import { RegisterStreamFormatError } from '../lib/register_stream_format';

jest.mock('express-validator', () => ({
  matchedData: (req, options) => Object.assign({}, ...options.locations.map((location) => req[location] || {})),
}));
jest.mock('../lib/export_access', () => ({
  ...jest.requireActual('../lib/export_access'),
  projectRecordsForExport: jest.fn(),
}));
jest.mock('../lib/import_upload', () => ({
  ...jest.requireActual('../lib/import_upload'),
  receiveImportUpload: jest.fn(),
}));

// The database answers on a later turn of the event loop, so the bytes written before it are already sent.
const later = <T>(value: () => T) => new Promise<T>((resolve, reject) => setImmediate(() => Promise.resolve().then(value).then(resolve, reject)));

type RecordsQuery = { registerId: number; keyId: number };
type Page = { id: string; data?: string }[];

/** A source of pages that reads `count` pages of a key, one for each request of the consumer. */
const pagesOf = (count: number, read: (keyId: number, index: number) => Page) =>
  async function* ({ keyId }: RecordsQuery) {
    for (let index = 0; index < count; index++) yield await later(() => read(keyId, index));
  };

const setup = (trusted: boolean) => {
  const save = jest.fn();
  const iteratePages = jest.fn(pagesOf(1, (keyId) => [{ id: `r-${keyId}` }]));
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
    recordModel: { iteratePages },
  });
  return { controller, iteratePages, save };
};

// The client and the export are joined by a Unix socket: a local proxy that intercepts loopback TCP takes in the whole answer, so a client
// that does not read would not hold the export back.
let socketDir: string;
let socketCount = 0;

/** Serves the export over HTTP. `handled` settles with the handler; `written` counts the record chunks. */
const serve = (controller: RegistersController) => {
  const written = jest.fn();
  let finish: (result: Promise<unknown>) => void;
  const handled = new Promise<unknown>((resolve) => (finish = resolve));
  let closed: () => void;
  const connectionClosed = new Promise<void>((resolve) => (closed = resolve));

  const app = express();
  app.get('/', (req: Request, res: Response) => {
    Object.assign(req, { auth: { user: 'reader' } });
    Object.defineProperty(req, 'query', { value: { with_data: true } });
    Object.assign(req.params, { id: 1 });
    const write = res.write.bind(res);
    jest.spyOn(res, 'write').mockImplementation((chunk: string, callback?: BufferEncoding | ((error?: Error) => void)) => {
      if (chunk.startsWith(RECORD_SEPARATOR)) written();
      return write(chunk, callback as (error?: Error) => void);
    });
    res.on('close', () => closed());
    finish(Promise.resolve(controller.streamExport(req, res)));
  });
  const socketPath = path.join(socketDir, `${++socketCount}.sock`);
  const server = app.listen(socketPath);
  return { server, socketPath, handled, connectionClosed, written };
};

const readAll = (res: http.IncomingMessage): Promise<{ body: string; complete: boolean }> =>
  new Promise((resolve) => {
    let body = '';
    res.setEncoding('utf8');
    res.on('data', (chunk) => (body += chunk));
    res.on('error', () => undefined);
    res.on('close', () => resolve({ body, complete: res.complete }));
  });

/** Calls the export over a plain socket: unlike the HTTP client, it reads nothing until asked to. */
const connectUnread = (socketPath: string) => {
  const client = net.connect(socketPath);
  client.write('GET / HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n');
  return client;
};

/** The raw answer, chunked framing included. */
const readRaw = (client: net.Socket): Promise<string> =>
  new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    client.on('data', (chunk: Buffer) => chunks.push(chunk));
    client.on('end', () => resolve(Buffer.concat(chunks).toString()));
    client.on('error', reject);
  });

/** Calls the export over HTTP and tells whether the answer was complete. */
const download = async (controller: RegistersController): Promise<{ body: string; complete: boolean }> => {
  const { server, socketPath } = serve(controller);
  try {
    return await new Promise((resolve, reject) => {
      http.get({ socketPath, path: '/', agent: false }, (res) => resolve(readAll(res))).on('error', reject);
    });
  } finally {
    server.close();
  }
};

/** Waits until the export stops writing records. */
const stalled = async (written: jest.Mock) => {
  let seen: number;
  do {
    seen = written.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 100));
  } while (!seen || seen !== written.mock.calls.length);
};

// Far more than the socket buffers hold, so that a client that does not read blocks the export.
const LARGE_PAGES = 40;
const LARGE_DATA = 'x'.repeat(1024 * 1024);

describe('RegistersController.streamExport', () => {
  const unhandled = jest.fn();

  beforeAll(() => {
    socketDir = fs.mkdtempSync(path.join(os.tmpdir(), 'register-stream-'));
    process.on('unhandledRejection', unhandled);
  });
  afterAll(() => {
    process.off('unhandledRejection', unhandled);
    fs.rmSync(socketDir, { recursive: true, force: true });
  });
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
    context.iteratePages.mockImplementation(
      pagesOf(1, (keyId) => {
        if (keyId === 20) throw new Error('db is down');
        return [{ id: 'r-10' }];
      }),
    );
    await expectCutOff(context, 'db is down');
  });

  it('closes the connection without the end mark when reading the second page of a key fails', async () => {
    const context = setup(true);
    context.iteratePages.mockImplementation(
      pagesOf(2, (keyId, index) => {
        if (index === 1) throw new Error('db is down');
        return [{ id: `r-${keyId}` }];
      }),
    );
    await expectCutOff(context, 'db is down');
  });

  const setupLargeExport = () => {
    const context = setup(true);
    const readPage = jest.fn((keyId: number, index: number) => [{ id: `r-${keyId}-${index}`, data: LARGE_DATA }]);
    context.iteratePages.mockImplementation(pagesOf(LARGE_PAGES, readPage));
    return { ...context, readPage };
  };

  it('reads no further pages while the client does not read, then completes the file', async () => {
    const { controller, readPage } = setupLargeExport();
    const { server, socketPath, written } = serve(controller);
    try {
      const client = connectUnread(socketPath);
      await stalled(written);
      expect(readPage.mock.calls.length).toBeLessThan(2 * LARGE_PAGES);
      expect(written.mock.calls.length).toBe(readPage.mock.calls.length);

      const answer = await readRaw(client);
      expect(readPage).toHaveBeenCalledTimes(2 * LARGE_PAGES);
      // The end mark, then the last chunk of a complete answer.
      expect(answer.endsWith(`${formatEndMark(2 * LARGE_PAGES)}\r\n0\r\n\r\n`)).toBe(true);
    } finally {
      server.close();
    }
  }, 30000);

  // The response counts such text in bytes and the socket in characters, so Node can fail to emit `drain` for it.
  it('completes the file for a late client when the records hold multibyte text', async () => {
    const context = setup(true);
    const page = Array.from({ length: 50 }, (_, index) => ({ id: `r-${index}`, data: 'ж'.repeat(10000) }));
    context.iteratePages.mockImplementation(pagesOf(10, () => page));
    const recordsCount = 2 * 10 * page.length;
    const { server, socketPath, written } = serve(context.controller);
    try {
      const client = connectUnread(socketPath);
      await stalled(written);
      expect(written.mock.calls.length).toBeLessThan(recordsCount);

      const answer = await readRaw(client);
      expect(answer.endsWith(`${formatEndMark(recordsCount)}\r\n0\r\n\r\n`)).toBe(true);
    } finally {
      server.close();
    }
  }, 30000);

  it('stops when the client disconnects while the export waits for it', async () => {
    const { controller, readPage, save } = setupLargeExport();
    const { server, socketPath, written, handled } = serve(controller);
    try {
      const client = connectUnread(socketPath);
      await stalled(written);
      const pagesRead = readPage.mock.calls.length;
      // The export has not finished: there is still something to stop.
      expect(pagesRead).toBeLessThan(2 * LARGE_PAGES);

      client.destroy();
      await handled;
      expect(readPage).toHaveBeenCalledTimes(pagesRead);
      expect(written).toHaveBeenCalledTimes(pagesRead);
      expect(save).not.toHaveBeenCalled();
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      server.close();
    }
  }, 30000);

  it.each([
    ['records to write', [{ id: 'late' }]],
    ['no visible records', []],
  ])('stops when the client disconnects while a page with %s is being read', async (_name, latePage: Page) => {
    const context = setup(true);
    let requested: () => void;
    const secondRequested = new Promise<void>((resolve) => (requested = resolve));
    let release: (page: Page) => void;
    const secondPage = new Promise<Page>((resolve) => (release = resolve));
    const thirdPage = jest.fn();
    context.iteratePages.mockImplementation(async function* () {
      yield [{ id: 'first' }];
      requested();
      yield await secondPage;
      thirdPage();
    });
    const { server, socketPath, written, handled, connectionClosed } = serve(context.controller);
    try {
      const client = connectUnread(socketPath);
      await secondRequested;
      client.destroy();
      await connectionClosed;
      release(latePage);
      await handled;

      expect(thirdPage).not.toHaveBeenCalled();
      expect(context.iteratePages).toHaveBeenCalledTimes(1);
      expect(written).toHaveBeenCalledTimes(1);
      expect(context.save).not.toHaveBeenCalled();
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      server.close();
    }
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

describe('RegistersController.streamImport', () => {
  const run = async (importResult: () => Promise<object>, accessInfo?: object) => {
    const close = jest.fn().mockResolvedValue(undefined);
    jest.mocked(receiveImportUpload).mockResolvedValue({ read: jest.fn(), close });
    const save = jest.fn();
    const importUpload = jest.fn(importResult);
    const controller: RegistersController = Object.create(RegistersController.prototype);
    Object.assign(controller, {
      config: { server: { maxBulkBodySize: '256mb' }, log: {} },
      log: { save },
      registerStreamImportBusiness: { import: importUpload },
    });
    const app = express();
    app.post('/', (req: Request, res: Response) => {
      Object.assign(req, { auth: { user: 'tester' }, accessInfo });
      return controller.streamImport(req, res);
    });
    const server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    try {
      const address = server.address() as net.AddressInfo;
      const answer = await new Promise<{ status: number; body: string }>((resolve, reject) => {
        const request = http.request({ port: address.port, host: '127.0.0.1', method: 'POST', agent: false }, (res) =>
          readAll(res).then(({ body }) => resolve({ status: res.statusCode, body })),
        );
        request.on('error', reject);
        request.end('file');
      });
      return { ...answer, close, save, importUpload };
    } finally {
      server.close();
    }
  };

  it('closes the upload after success', async () => {
    const { status, body, close } = await run(async () => ({ clearRecordsSkipped: false }));
    expect(status).toBe(200);
    expect(JSON.parse(body)).toEqual({ data: { clearRecordsSkipped: false } });
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('passes the access info of the request to the import', async () => {
    const accessInfo = { userId: 'u1', userName: 'User One', assertedBy: 'tester' };
    const { importUpload } = await run(async () => ({}), accessInfo);
    expect(importUpload).toHaveBeenCalledWith(expect.anything(), { clearRecords: false, user: 'tester', accessInfo });
  });

  it('closes the upload after a damaged file', async () => {
    const { status, body, close } = await run(async () => {
      throw new RegisterStreamFormatError('record 1 is cut off');
    });
    expect(status).toBe(400);
    expect(JSON.parse(body).error.message).toBe('Import file is damaged: record 1 is cut off.');
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('closes the upload after an unexpected error and answers with a general message', async () => {
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);
    const { status, body, close } = await run(async () => {
      throw new Error('relation "records" does not exist');
    });
    process.off('unhandledRejection', unhandled);
    expect(status).toBe(500);
    expect(JSON.parse(body).error.message).toBe('Internal server error');
    expect(close).toHaveBeenCalledTimes(1);
    expect(unhandled).not.toHaveBeenCalled();
  });
});
