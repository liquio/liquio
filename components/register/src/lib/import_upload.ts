import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import type { IncomingMessage } from 'node:http';
import os from 'node:os';
import path from 'node:path';

import bytes from 'bytes';

import { getLog } from './context';
import { PublicError } from './public_error';

export interface ImportUpload {
  /** File content without the multipart wrapper. Every call starts from the beginning. */
  read(): AsyncIterable<Buffer>;
  /** Releases the storage. Safe to call more than once. */
  close(): Promise<void>;
}

export class UploadTooLargeError extends PublicError {
  readonly httpStatusCode = 413;

  constructor(maxBytes: number) {
    super(`Import file is too large. Max ${maxBytes} bytes.`);
    this.name = 'UploadTooLargeError';
  }
}

export class UnsupportedUploadTypeError extends PublicError {
  readonly httpStatusCode = 415;

  constructor() {
    super('Unsupported content type. Send the file as multipart/form-data or as a raw body.');
    this.name = 'UnsupportedUploadTypeError';
  }
}

export class MalformedUploadError extends PublicError {
  readonly httpStatusCode = 400;

  constructor(reason: string) {
    super(`Import file is damaged: ${reason}.`);
    this.name = 'MalformedUploadError';
  }
}

export class UploadAbortedError extends Error {
  readonly httpStatusCode = 400;

  constructor() {
    super('Import upload was aborted.');
    this.name = 'UploadAbortedError';
  }
}

export class UploadStorageError extends Error {
  readonly httpStatusCode = 500;

  constructor(error: unknown) {
    super(`Unable to store the import file: ${error instanceof Error ? error.message : String(error)}`);
    this.name = 'UploadStorageError';
  }
}

const READ_CHUNK_BYTES = 64 * 1024;
// Bounds what is kept in memory while looking for the end of a delimiter line or of part headers.
const MAX_PADDING_BYTES = 1024;
const MAX_HEADERS_BYTES = 16 * 1024;

const CRLF = Buffer.from('\r\n');
const HEADERS_END = Buffer.from('\r\n\r\n');
const DASH = '-'.charCodeAt(0);
const CR = '\r'.charCodeAt(0);
const LF = '\n'.charCodeAt(0);
const SPACE = ' '.charCodeAt(0);
const TAB = '\t'.charCodeAt(0);

/** Bytes, or undefined for no limit (unset or unreadable value; an unreadable one is logged). Same units as the JSON body limit. */
export function parseUploadLimit(value: string | undefined): number | undefined {
  if (!value) return undefined;
  // body-parser reads `maxBulkBodySize` with the same function.
  const limit = bytes.parse(value);
  if (limit === null) {
    getLog().save('import-upload-limit-unreadable', { value }, 'error');
    return undefined;
  }
  return limit;
}

async function* readBody(req: IncomingMessage, maxBytes: number | undefined): AsyncGenerator<Buffer> {
  let received = 0;
  try {
    // The request must survive an early exit: the caller still has to answer on its connection.
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      received += chunk.length;
      if (maxBytes !== undefined && received > maxBytes) throw new UploadTooLargeError(maxBytes);
      yield chunk;
    }
  } catch (error) {
    if (error instanceof UploadTooLargeError) throw error;
    throw new UploadAbortedError();
  }
  if (!req.complete) throw new UploadAbortedError();
}

type DelimiterEnd = { type: 'part'; next: number } | { type: 'close' | 'content' | 'incomplete' };

/** Tells what follows a found boundary: only `--` or a line end (after optional padding) make it a delimiter. */
function readDelimiterEnd(data: Buffer, start: number): DelimiterEnd {
  if (data.length < start + 2) return { type: 'incomplete' };
  if (data[start] === DASH && data[start + 1] === DASH) return { type: 'close' };

  let position = start;
  while (data[position] === SPACE || data[position] === TAB) position++;
  if (position - start > MAX_PADDING_BYTES) return { type: 'content' };
  if (position < data.length && data[position] !== CR) return { type: 'content' };
  if (data.length < position + 2) return { type: 'incomplete' };
  return data[position + 1] === LF ? { type: 'part', next: position + 2 } : { type: 'content' };
}

const hasFileName = (headers: string): boolean => /^content-disposition:.*;\s*filename\*?=/im.test(headers);

/**
 * Yields the content of the first part with a file name, or of the first part if none has one.
 * `null` means that what was yielded before belongs to another part and must be discarded.
 */
async function* extractFilePart(body: AsyncIterable<Buffer>, boundary: string): AsyncGenerator<Buffer | null> {
  const delimiter = Buffer.from(`\r\n--${boundary}`);
  // The first delimiter has no line end before it.
  let pending: Buffer = CRLF;
  let state: 'preamble' | 'headers' | 'content' | 'epilogue' = 'preamble';
  let hasPart = false;
  let hasFile = false;
  let isStored = false;

  for await (const chunk of body) {
    // Read to the end anyway: the limit counts the whole body.
    if (state === 'epilogue') continue;
    pending = Buffer.concat([pending, chunk]);

    for (;;) {
      if (state === 'headers') {
        const hasNoHeaders = pending.subarray(0, CRLF.length).equals(CRLF);
        const end = hasNoHeaders ? 0 : pending.indexOf(HEADERS_END);
        if (end > MAX_HEADERS_BYTES || (end < 0 && pending.length > MAX_HEADERS_BYTES)) {
          throw new MalformedUploadError('the part headers are too long');
        }
        if (end < 0) break;

        const isFile = hasFileName(pending.toString('latin1', 0, end));
        isStored = !hasFile && (isFile || !hasPart);
        if (isStored && hasPart) yield null;
        hasPart = true;
        hasFile ||= isFile;
        pending = pending.subarray(end + (hasNoHeaders ? CRLF.length : HEADERS_END.length));
        state = 'content';
        continue;
      }

      const found = pending.indexOf(delimiter);
      // Without a match, the tail may be the start of a delimiter.
      const contentLength = found < 0 ? Math.max(pending.length - delimiter.length + 1, 0) : found;
      if (state === 'content' && isStored && contentLength) yield pending.subarray(0, contentLength);
      pending = pending.subarray(contentLength);
      if (found < 0) break;

      const end = readDelimiterEnd(pending, delimiter.length);
      if (end.type === 'incomplete') break;
      if (end.type === 'content') {
        if (state === 'content' && isStored) yield pending.subarray(0, 1);
        pending = pending.subarray(1);
      } else if (end.type === 'part') {
        pending = pending.subarray(end.next);
        state = 'headers';
      } else {
        if (!hasPart) throw new MalformedUploadError('there is no file part');
        state = 'epilogue';
        pending = Buffer.alloc(0);
        break;
      }
    }
  }

  if (state !== 'epilogue') throw new MalformedUploadError('the closing boundary is missing');
}

/** Returns the multipart boundary, or undefined when the body is the file itself. */
function readBoundary(contentType: string): string | undefined {
  const mediaType = contentType.split(';')[0].trim().toLowerCase();
  if (mediaType === 'application/json') throw new UnsupportedUploadTypeError();
  if (mediaType !== 'multipart/form-data') return undefined;

  const match = /;\s*boundary=(?:"([^"]+)"|([^\s;"]+))/i.exec(contentType);
  if (!match) throw new MalformedUploadError('the multipart boundary is missing');
  return match[1] ?? match[2];
}

async function writeAll(file: fs.promises.FileHandle, data: Buffer, position: number): Promise<void> {
  let written = 0;
  while (written < data.length) {
    const { bytesWritten } = await file.write(data, written, data.length - written, position + written);
    written += bytesWritten;
  }
}

/** A file without a name: nothing is left on disk after `close()` or a crash. */
async function openStorage(): Promise<fs.promises.FileHandle> {
  const filePath = path.join(os.tmpdir(), `register-import-${randomUUID()}`);
  const file = await fs.promises.open(filePath, 'wx+', 0o600);
  try {
    await fs.promises.unlink(filePath);
  } catch (error) {
    await file.close();
    throw error;
  }
  return file;
}

async function* readStorage(file: fs.promises.FileHandle, size: number): AsyncGenerator<Buffer> {
  let position = 0;
  while (position < size) {
    // A new buffer each time: the consumer may keep the previous one.
    const buffer = Buffer.alloc(Math.min(READ_CHUNK_BYTES, size - position));
    let bytesRead: number;
    try {
      ({ bytesRead } = await file.read(buffer, 0, buffer.length, position));
    } catch (error) {
      throw new UploadStorageError(error);
    }
    if (!bytesRead) throw new UploadStorageError('unexpected end of file');
    position += bytesRead;
    yield buffer.subarray(0, bytesRead);
  }
}

/** Resolves when the whole request body is stored. On any error the storage is already released. */
export async function receiveImportUpload(req: IncomingMessage, options: { maxBytes?: number }): Promise<ImportUpload> {
  const { maxBytes } = options;
  const boundary = readBoundary(req.headers['content-type'] ?? '');
  if (maxBytes !== undefined && Number(req.headers['content-length']) > maxBytes) throw new UploadTooLargeError(maxBytes);

  let file: fs.promises.FileHandle;
  try {
    file = await openStorage();
  } catch (error) {
    throw new UploadStorageError(error);
  }

  let size = 0;
  try {
    const body = readBody(req, maxBytes);
    for await (const piece of boundary === undefined ? body : extractFilePart(body, boundary)) {
      try {
        if (piece === null) {
          await file.truncate(0);
          size = 0;
        } else {
          await writeAll(file, piece, size);
          size += piece.length;
        }
      } catch (error) {
        throw new UploadStorageError(error);
      }
    }
  } catch (error) {
    // The first error is the one to report.
    await file.close().catch(() => undefined);
    throw error;
  }

  return {
    read: () => readStorage(file, size),
    // FileHandle.close() resolves again when the file is already closed.
    close: () => file.close(),
  };
}
