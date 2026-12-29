import { TextDecoder } from 'node:util';

import { PublicError } from './public_error';

// Stream file: <structure> REGISTER_SEPARATOR { RECORD_SEPARATOR <record> }* END_SEPARATOR {"records":<n>},
// or the structure alone. A separator counts only between JSON documents, so record text may contain it.
// The end mark has "reduced":true when the exporter had no full access: records or fields may be left out.
export const REGISTER_SEPARATOR = 'export_#@ec1bc454b33d11ecb909-0242ac120002&^%_import';
export const RECORD_SEPARATOR = 'export_*&#$5782b2c7-4f234df9&!+*&?_import-';
export const END_SEPARATOR = 'export_&%#$7c1e40d2-9b6f4a58!*^&_import-end';

export type RegisterStreamItem =
  | { type: 'structure'; value: Record<string, unknown> }
  | { type: 'record'; position: number; value: Record<string, unknown> }
  // After the records of a complete file that does not hold everything.
  | { type: 'reduced'; value: Record<string, unknown> };

/** Damaged file. Public message, no file content in it. */
export class RegisterStreamFormatError extends PublicError {
  readonly httpStatusCode = 400;

  constructor(reason: string) {
    super(`Import file is damaged: ${reason}.`);
    this.name = 'RegisterStreamFormatError';
  }
}

export function formatEndMark(recordsCount: number, isReduced = false): string {
  return END_SEPARATOR + JSON.stringify({ records: recordsCount, reduced: isReduced || undefined });
}

const byteSet = (chars: string): Set<number> => new Set(Buffer.from(chars));

const WHITESPACE = byteSet(' \t\r\n');
const OPENING = byteSet('{[');
const CLOSING = byteSet('}]');
// Every byte that valid JSON can have outside a string. Anything else (such as the next separator after a broken
// document) stops the scan, so that the rest of a damaged file is not collected in memory.
const OUTSIDE_STRING = byteSet('{}[]:, \t\r\n"-+.0123456789eEtrufalsn');
const QUOTE = '"'.charCodeAt(0);
const BACKSLASH = '\\'.charCodeAt(0);
const OBJECT_START = '{'.charCodeAt(0);
const FIRST_PRINTABLE = 0x20;

/** Reads the file piece by piece; keeps only the bytes not consumed yet. */
class StreamCursor {
  private pending: Buffer = Buffer.alloc(0);
  private readonly decoder = new TextDecoder('utf-8', { fatal: true });

  constructor(private readonly chunks: AsyncIterator<Buffer>) {}

  private async nextChunk(): Promise<Buffer | undefined> {
    const { done, value } = await this.chunks.next();
    return done ? undefined : value;
  }

  private async fill(length: number): Promise<void> {
    while (this.pending.length < length) {
      const chunk = await this.nextChunk();
      if (!chunk) return;
      this.pending = this.pending.length ? Buffer.concat([this.pending, chunk]) : chunk;
    }
  }

  /** Consumes `literal` if the file continues with it. */
  async skip(literal: string): Promise<boolean> {
    const expected = Buffer.from(literal);
    await this.fill(expected.length);
    if (!this.pending.subarray(0, expected.length).equals(expected)) return false;
    this.pending = this.pending.subarray(expected.length);
    return true;
  }

  /** Consumes whitespace and tells whether nothing else is left. */
  async atEnd(): Promise<boolean> {
    for (;;) {
      await this.fill(1);
      if (!this.pending.length) return true;
      let position = 0;
      while (position < this.pending.length && WHITESPACE.has(this.pending[position])) position++;
      this.pending = this.pending.subarray(position);
      if (this.pending.length) return false;
    }
  }

  async readObject(name: string): Promise<Record<string, unknown>> {
    await this.fill(1);
    if (this.pending[0] !== OBJECT_START) throw new RegisterStreamFormatError(`${name} is not a JSON object`);

    const parts: Buffer[] = [];
    let depth = 0;
    let inString = false;
    let isEscaped = false;
    for (;;) {
      for (let position = 0; position < this.pending.length; position++) {
        const byte = this.pending[position];
        if (inString) {
          if (byte < FIRST_PRINTABLE) throw new RegisterStreamFormatError(`${name} is not valid JSON`);
          if (isEscaped) isEscaped = false;
          else if (byte === BACKSLASH) isEscaped = true;
          else if (byte === QUOTE) inString = false;
          continue;
        }
        if (!OUTSIDE_STRING.has(byte)) throw new RegisterStreamFormatError(`${name} is not valid JSON`);
        if (byte === QUOTE) inString = true;
        else if (OPENING.has(byte)) depth++;
        else if (CLOSING.has(byte) && --depth === 0) {
          parts.push(this.pending.subarray(0, position + 1));
          this.pending = this.pending.subarray(position + 1);
          return this.parse(Buffer.concat(parts), name);
        }
      }
      parts.push(this.pending);
      const chunk = await this.nextChunk();
      if (!chunk) throw new RegisterStreamFormatError(`${name} is cut off`);
      this.pending = chunk;
    }
  }

  // The text starts with `{`, so a successful parse gives an object. Parser errors quote the input: they are dropped.
  private parse(bytes: Buffer, name: string): Record<string, unknown> {
    try {
      return JSON.parse(this.decoder.decode(bytes));
    } catch {
      throw new RegisterStreamFormatError(`${name} is not valid JSON`);
    }
  }
}

/**
 * Yields the structure, then the records in file order. Returns normally only after a complete file; otherwise throws
 * RegisterStreamFormatError. Errors of `chunks` pass through unchanged.
 */
export async function* readRegisterStream(chunks: AsyncIterable<Buffer>): AsyncGenerator<RegisterStreamItem> {
  const iterator = chunks[Symbol.asyncIterator]();
  try {
    const cursor = new StreamCursor(iterator);
    yield { type: 'structure', value: await cursor.readObject('the register description') };

    if (!(await cursor.skip(REGISTER_SEPARATOR))) {
      if (await cursor.atEnd()) return;
      throw new RegisterStreamFormatError('unexpected data after the register description');
    }

    let count = 0;
    while (await cursor.skip(RECORD_SEPARATOR)) {
      count++;
      yield { type: 'record', position: count, value: await cursor.readObject(`record ${count}`) };
    }

    if (!(await cursor.skip(END_SEPARATOR))) {
      throw new RegisterStreamFormatError(`the end mark is missing after record ${count}`);
    }
    const endMark = await cursor.readObject('the end mark');
    if (endMark.records !== count) throw new RegisterStreamFormatError('the end mark does not match the number of records');
    const { reduced = false } = endMark;
    if (typeof reduced !== 'boolean') throw new RegisterStreamFormatError('the end mark is not valid');
    if (!(await cursor.atEnd())) throw new RegisterStreamFormatError('unexpected data after the end mark');
    if (reduced) yield { type: 'reduced', value: endMark };
  } finally {
    await iterator.return?.();
  }
}
