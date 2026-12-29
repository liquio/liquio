import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import bodyParser from 'body-parser';

import {
  type ImportUpload,
  MalformedUploadError,
  parseUploadLimit,
  receiveImportUpload,
  UnsupportedUploadTypeError,
  UploadAbortedError,
  UploadStorageError,
  UploadTooLargeError,
} from './import_upload';

const BOUNDARY = '----WebKitFormBoundary7MA4YWxkTrZu0gW';
const TEMPLATES = path.resolve(__dirname, '../../../../config-templates/register');

/** `server.maxBulkBodySize` as loaded from a configuration directory that doesn't set it. */
function loadDefaultLimit(): string {
  const envBackup = { ...process.env };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'import-upload-config-'));
  try {
    fs.cpSync(TEMPLATES, dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'auth.json'), JSON.stringify({ tokens: ['Basic dGVzdDp0ZXN0LXBhc3MtMTIzNA=='], limitedAccess: [] }));
    const server = JSON.parse(fs.readFileSync(path.join(dir, 'server.json'), 'utf8'));
    delete server.maxBulkBodySize;
    fs.writeFileSync(path.join(dir, 'server.json'), JSON.stringify(server));
    process.env.CONFIG_PATH = dir;
    delete process.env.SECRET_PATH;
    delete process.env.LIQUIO_CONFIG_PREFIX;
    delete process.env.LIQUIO_CFG_REGISTER_server;
    let limit = '';
    jest.isolateModules(() => {
      limit = require('./config').config.server.maxBulkBodySize;
    });
    return limit;
  } finally {
    process.env = envBackup;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const FILE_CONTENT = '{"name":"Реєстр"}\r\n{"a":1}';

interface Outcome {
  upload?: ImportUpload;
  error?: Error;
  request: IncomingMessage;
}

interface SendOptions {
  maxBytes?: number;
  headers?: http.OutgoingHttpHeaders;
  /** Written one by one; with several of them the request is chunked unless a length is declared. */
  chunks?: Array<string | Buffer>;
  end?: boolean;
  afterWrite?: (client: http.ClientRequest) => void;
  prepare?: (req: IncomingMessage, res: ServerResponse) => Promise<void>;
}

describe('import upload', () => {
  let server: http.Server;
  let tempDir: string;
  let clients: http.ClientRequest[];
  const uploads: ImportUpload[] = [];

  beforeAll(async () => {
    server = http.createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'import-upload-spec-'));
    jest.spyOn(os, 'tmpdir').mockReturnValue(tempDir);
    clients = [];
  });

  afterEach(async () => {
    await Promise.all(uploads.splice(0).map((upload) => upload.close()));
    clients.forEach((client) => client.destroy());
    server.closeAllConnections();
    jest.restoreAllMocks();
    jest.clearAllMocks();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  async function send({ maxBytes = Number.MAX_SAFE_INTEGER, headers, chunks = [], end = true, afterWrite, prepare }: SendOptions): Promise<Outcome> {
    const outcome = new Promise<Outcome>((resolve) => {
      server.once('request', async (request: IncomingMessage, res: ServerResponse) => {
        await prepare?.(request, res);
        try {
          const upload = await receiveImportUpload(request, { maxBytes });
          uploads.push(upload);
          resolve({ upload, request });
        } catch (error) {
          resolve({ error, request });
        }
        res.end();
      });
    });

    const { port } = server.address() as AddressInfo;
    // No pooled connection: afterEach closes the server side of it.
    const client = http.request({ port, host: '127.0.0.1', method: 'POST', headers, agent: false });
    clients.push(client);
    // The server may answer, or the test may hang up, before the body is sent.
    client.on('error', () => undefined);
    client.on('response', (response) => response.resume());
    client.flushHeaders();
    for (const chunk of chunks) {
      client.write(chunk);
      // Lets the server receive the pieces separately.
      if (chunks.length > 1) await delay(1);
    }
    afterWrite?.(client);
    if (end) client.end();
    return outcome;
  }

  async function content(upload: ImportUpload): Promise<Buffer> {
    const parts: Buffer[] = [];
    for await (const part of upload.read()) parts.push(part);
    return Buffer.concat(parts);
  }

  const storedFiles = (): string[] => fs.readdirSync(tempDir);

  const openFiles = (): string[] =>
    fs.readdirSync('/proc/self/fd').flatMap((fd) => {
      try {
        const target = fs.readlinkSync(`/proc/self/fd/${fd}`);
        return target.startsWith(tempDir) ? [target] : [];
      } catch {
        // The descriptor of the listing itself is already closed.
        return [];
      }
    });

  const expectReleased = (): void => {
    expect(storedFiles()).toEqual([]);
    expect(openFiles()).toEqual([]);
  };

  const part = (body: string, name = 'file', fileName: string | null = 'export.bin'): string =>
    `Content-Disposition: form-data; name="${name}"${fileName === null ? '' : `; filename="${fileName}"`}\r\n` +
    `Content-Type: application/octet-stream\r\n\r\n${body}`;

  const multipart = (parts: string[], boundary = BOUNDARY): string =>
    `${parts.map((item) => `--${boundary}\r\n${item}\r\n`).join('')}--${boundary}--\r\n`;

  const sendMultipart = (body: string, options: SendOptions = {}, boundary = `boundary=${BOUNDARY}`): Promise<Outcome> =>
    send({ headers: { 'content-type': `multipart/form-data; ${boundary}` }, chunks: [body], ...options });

  async function expectContent(outcome: Outcome, expected: string | Buffer): Promise<void> {
    expect(outcome.error).toBeUndefined();
    expect((await content(outcome.upload)).equals(Buffer.from(expected))).toBe(true);
  }

  function expectError(outcome: Outcome, type: new (...args: never[]) => Error, status: number, message?: string): void {
    expect(outcome.error).toBeInstanceOf(type);
    expect(outcome.error).toMatchObject({ httpStatusCode: status, ...(message && { message, isPublic: true }) });
    expectReleased();
  }

  describe('receiveImportUpload', () => {
    it.each(['text/plain', 'application/octet-stream', undefined])('stores a raw body of type %s and reads it twice', async (type) => {
      const body = Buffer.concat([Buffer.from(FILE_CONTENT), Buffer.from([0, 255, 13, 10])]);

      const outcome = await send({ headers: type ? { 'content-type': type } : {}, chunks: [body] });

      await expectContent(outcome, body);
      await expectContent(outcome, body);
    });

    it.each([
      ['WebKit', BOUNDARY, `boundary=${BOUNDARY}`],
      ['curl', '------------------------ab12', 'boundary=------------------------ab12'],
      ['quoted', 'quoted boundary:1', 'boundary="quoted boundary:1"'],
    ])('keeps only the file content with a %s boundary', async (_name, boundary, parameter) => {
      const outcome = await sendMultipart(multipart([part(FILE_CONTENT)], boundary), {}, parameter);

      await expectContent(outcome, FILE_CONTENT);
    });

    it('takes the file part that follows a text field', async () => {
      const field = 'Content-Disposition: form-data; name="comment"\r\n\r\na long text that must be discarded';

      const outcome = await sendMultipart(multipart([field, part(FILE_CONTENT), part('second file')]));

      await expectContent(outcome, FILE_CONTENT);
    });

    it('takes the first part when none has a file name', async () => {
      const outcome = await sendMultipart(multipart([part('first', 'a', null), part('second', 'b', null)]));

      await expectContent(outcome, 'first');
    });

    it('keeps text that looks like the wrapper', async () => {
      const body = [
        'a',
        '--',
        'Content-Type: text/plain',
        '',
        `--${BOUNDARY.slice(0, -1)}`,
        `--${BOUNDARY}x`,
        `--${BOUNDARY}-x`,
        `--${BOUNDARY}  x`,
        `--${BOUNDARY}\rx`,
        '',
      ].join('\r\n');

      const outcome = await sendMultipart(multipart([part(body)]));

      await expectContent(outcome, body);
    });

    it('keeps the content when the body arrives byte by byte', async () => {
      const body = Buffer.from(`preamble\r\n${multipart([part('є\r\n--')], 'b1')}epilogue`);
      const chunks = Array.from(body, (byte) => Buffer.from([byte]));

      const outcome = await sendMultipart('', { chunks }, 'boundary=b1');

      await expectContent(outcome, 'є\r\n--');
    });

    it.each([
      ['no boundary parameter', 'charset=utf-8', multipart([part('x')]), 'the multipart boundary is missing'],
      ['no part', `boundary=${BOUNDARY}`, `--${BOUNDARY}--\r\n`, 'there is no file part'],
      ['no closing boundary', `boundary=${BOUNDARY}`, `--${BOUNDARY}\r\n${part('x')}\r\n`, 'the closing boundary is missing'],
      ['no boundary in the body', `boundary=${BOUNDARY}`, 'x', 'the closing boundary is missing'],
      ['endless part headers', `boundary=${BOUNDARY}`, `--${BOUNDARY}\r\n${'x'.repeat(20000)}`, 'the part headers are too long'],
    ])('rejects a multipart body with %s', async (_name, parameter, body, reason) => {
      const outcome = await sendMultipart(body, {}, parameter);

      expectError(outcome, MalformedUploadError, 400, `Import file is damaged: ${reason}.`);
    });

    it('rejects a declared length over the limit without reading the body', async () => {
      const open = jest.spyOn(fs.promises, 'open');

      const outcome = await send({ maxBytes: 10, headers: { 'content-length': 11 }, end: false });

      expectError(outcome, UploadTooLargeError, 413, 'Import file is too large. Max 10 bytes.');
      expect(outcome.request.readableDidRead).toBe(false);
      expect(open).not.toHaveBeenCalled();
    });

    it('stops receiving a chunked upload that passes the limit', async () => {
      const outcome = await send({ maxBytes: 10, chunks: ['123456', '789012'], end: false });

      expectError(outcome, UploadTooLargeError, 413, 'Import file is too large. Max 10 bytes.');
      expect(outcome.request.complete).toBe(false);
      expect(outcome.request.destroyed).toBe(false);
    });

    it.each([
      ['declared', { 'content-length': 10 }],
      ['chunked', {}],
    ])('accepts a %s body of exactly the limit', async (_name, headers) => {
      const outcome = await send({ maxBytes: 10, headers, chunks: ['1234567890'] });

      await expectContent(outcome, '1234567890');
    });

    it('rejects a chunked body one byte over the limit', async () => {
      const outcome = await send({ maxBytes: 10, chunks: ['1234567890', '1'] });

      expectError(outcome, UploadTooLargeError, 413);
    });

    it('stores a large body under the limit', async () => {
      const body = Buffer.alloc(2 * 1024 * 1024, 'abcdefg');

      const outcome = await send({ chunks: [body] });

      await expectContent(outcome, body);
    });

    it('rejects a JSON body that the JSON parser has already read', async () => {
      const parser = bodyParser.json();

      const outcome = await send({
        headers: { 'content-type': 'application/json; charset=utf-8' },
        chunks: ['{"a":1}'],
        prepare: (req, res) => new Promise((resolve) => parser(req, res, () => resolve())),
      });

      expect(outcome.request.complete).toBe(true);
      expectError(outcome, UnsupportedUploadTypeError, 415, 'Unsupported content type. Send the file as multipart/form-data or as a raw body.');
    });

    it('settles when the client disconnects halfway', async () => {
      const outcome = await send({
        headers: { 'content-length': 100 },
        chunks: ['half'],
        end: false,
        // Late enough for the server to have started receiving.
        afterWrite: (client) => setTimeout(() => client.destroy(), 50),
      });

      expectError(outcome, UploadAbortedError, 400);
      expect(outcome.error).not.toHaveProperty('isPublic');
    });

    it.each(['write', 'open', 'unlink'] as const)('reports a storage failure of %s', async (operation) => {
      const failure = () => Promise.reject(new Error('ENOSPC: no space left on device'));
      if (operation === 'write') {
        const open = fs.promises.open;
        jest.spyOn(fs.promises, 'open').mockImplementation(async (...args) => Object.assign(await open(...args), { write: failure }));
      } else {
        jest.spyOn(fs.promises, operation).mockImplementation(failure);
      }

      const outcome = await send({ chunks: ['data'] });

      expect(outcome.error).toBeInstanceOf(UploadStorageError);
      expect(outcome.error).toMatchObject({ httpStatusCode: 500 });
      expect(outcome.error).not.toHaveProperty('isPublic');
      // A failed unlink is the one case where the name stays; the file is still empty.
      expect(openFiles()).toEqual([]);
      expect(storedFiles()).toHaveLength(operation === 'unlink' ? 1 : 0);
    });

    it('stores the upload in a private file without a name until closed', async () => {
      const open = jest.spyOn(fs.promises, 'open');

      const { upload } = await send({ chunks: ['data'] });

      expect(open).toHaveBeenCalledWith(expect.stringContaining(path.join(tempDir, 'register-import-')), 'wx+', 0o600);
      expect(storedFiles()).toEqual([]);
      expect(openFiles()).toHaveLength(1);

      await upload.close();
      await upload.close();

      expectReleased();
    });
  });

  describe('parseUploadLimit', () => {
    it.each([
      ['256mb', 268435456],
      ['1024', 1024],
      ['1 KB', 1024],
    ])('reads %s', (value, expected) => {
      expect(parseUploadLimit(value)).toBe(expected);
    });

    it('refuses an upload over the default limit without reading the body', async () => {
      const maxBytes = parseUploadLimit(loadDefaultLimit());

      const outcome = await send({ maxBytes, headers: { 'content-length': 268435457 }, end: false });

      expectError(outcome, UploadTooLargeError, 413, 'Import file is too large. Max 268435456 bytes.');
      expect(outcome.request.readableDidRead).toBe(false);
    });
  });
});
