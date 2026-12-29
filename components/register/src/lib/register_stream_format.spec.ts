import {
  END_SEPARATOR,
  RECORD_SEPARATOR,
  REGISTER_SEPARATOR,
  RegisterStreamFormatError,
  RegisterStreamItem,
  formatEndMark,
  readRegisterStream,
} from './register_stream_format';

const structure = { id: 1, name: 'reg', keys: { data: [{ id: 2, schema: { type: 'object' } }] } };
const records = [
  { id: 'r1', data: { f: 'one' } },
  { id: 'r2', data: { list: [1, -2.5e3, true, false, null, []] } },
  { id: 'r3', data: {} },
];

const makeFile = (head: object = structure, items: object[] = records, count = items.length): string =>
  JSON.stringify(head) + REGISTER_SEPARATOR + items.map((item) => RECORD_SEPARATOR + JSON.stringify(item)).join('') + formatEndMark(count);

const expected = (head: object, items: object[]) => [
  { type: 'structure', value: head },
  ...items.map((value, index) => ({ type: 'record', position: index + 1, value })),
];

async function* toChunks(input: Buffer, size: number): AsyncGenerator<Buffer> {
  for (let offset = 0; offset < input.length; offset += size) yield input.subarray(offset, offset + size);
}

const read = async (input: string | Buffer, size = 65536): Promise<RegisterStreamItem[]> => {
  const items: RegisterStreamItem[] = [];
  for await (const item of readRegisterStream(toChunks(Buffer.from(input), size))) items.push(item);
  return items;
};

const readError = async (input: string | Buffer, size?: number): Promise<unknown> => {
  try {
    await read(input, size);
  } catch (error) {
    return error;
  }
  return undefined;
};

describe('readRegisterStream', () => {
  it('yields the structure and then the records of a complete file', async () => {
    await expect(read(makeFile())).resolves.toEqual(expected(structure, records));
  });

  it.each([1, 2, 3, 7, 4097, Number.MAX_SAFE_INTEGER])('gives the same items with chunks of %d bytes', async (size) => {
    const head = { ...structure, name: 'Реєстр 🗂' };
    const items = [...records, { id: 'r4', data: { f: 'Привіт 👋'.repeat(500) } }];
    await expect(read(makeFile(head, items), size)).resolves.toEqual(expected(head, items));
  });

  it('restores strings with brackets, escapes and separators', async () => {
    const text = `{ } [ \\" \\\\ undefined " \\ ${REGISTER_SEPARATOR}${RECORD_SEPARATOR}${END_SEPARATOR}{"records":0}`;
    const head = { ...structure, description: text };
    const items = [
      { id: 'a', data: { [text]: text } },
      { id: 'b', data: { f: '\\' } },
    ];
    await expect(read(makeFile(head, items), 5)).resolves.toEqual(expected(head, items));
  });

  it('accepts the register description alone', async () => {
    await expect(read(JSON.stringify(structure))).resolves.toEqual(expected(structure, []));
  });

  it('accepts a file with no records', async () => {
    await expect(read(makeFile(structure, []))).resolves.toEqual(expected(structure, []));
  });

  it.each(['\n', '\r\n', ' \t \n'])('accepts whitespace %j after the last part', async (tail) => {
    await expect(read(makeFile() + tail, 1)).resolves.toEqual(expected(structure, records));
    await expect(read(JSON.stringify(structure) + tail, 1)).resolves.toEqual(expected(structure, []));
  });

  it('rejects a file cut at any position after the register separator begins', async () => {
    const file = Buffer.from(makeFile(structure, [{ f: 'ї' }, { f: '2' }]));
    for (let length = Buffer.byteLength(JSON.stringify(structure)) + 1; length < file.length; length++) {
      expect(await readError(file.subarray(0, length))).toBeInstanceOf(RegisterStreamFormatError);
    }
  });

  it('rejects a file cut inside the structure', async () => {
    const head = Buffer.from(JSON.stringify(structure));
    for (let length = 1; length < head.length; length++) {
      expect(await readError(head.subarray(0, length))).toBeInstanceOf(RegisterStreamFormatError);
    }
  });

  const withReduced = (reduced: string) =>
    makeFile().replace(formatEndMark(records.length), () => `${END_SEPARATOR}{"records":${records.length},"reduced":${reduced}}`);

  it('marks only a reduced file in the end mark', () => {
    expect(formatEndMark(2)).toBe(`${END_SEPARATOR}{"records":2}`);
    expect(formatEndMark(2, true)).toBe(`${END_SEPARATOR}{"records":2,"reduced":true}`);
  });

  it('tells after the records that the file is reduced', async () => {
    const items = await read(withReduced('true'), 3);
    expect(items).toEqual([...expected(structure, records), { type: 'reduced', value: { records: records.length, reduced: true } }]);
  });

  it('accepts an end mark with reduced false', async () => {
    await expect(read(withReduced('false'))).resolves.toEqual(expected(structure, records));
  });

  it.each(['"yes"', '1', 'null'])('rejects reduced %s', async (value) => {
    await expect(read(withReduced(value))).rejects.toThrow(RegisterStreamFormatError);
  });

  it.each([records.length - 1, records.length + 1])('rejects the end mark count %d', async (count) => {
    await expect(read(makeFile(structure, records, count))).rejects.toThrow(RegisterStreamFormatError);
  });

  it.each([
    ['data after the end mark', `${makeFile()}x`],
    ['a record after the end mark', `${makeFile()}${RECORD_SEPARATOR}{}`],
    ['two end marks', `${makeFile()}${formatEndMark(records.length)}`],
    ['a second register separator', makeFile().replace(RECORD_SEPARATOR, () => REGISTER_SEPARATOR + RECORD_SEPARATOR)],
    [
      'undefined in place of the separators',
      makeFile().split(REGISTER_SEPARATOR).join('undefined').split(RECORD_SEPARATOR).join('undefined').split(END_SEPARATOR).join('undefined'),
    ],
    ['the file of the old export', `${JSON.stringify(structure)}undefinedundefined{"id":"r1"}`],
    ['empty input', ''],
    ['whitespace only', ' \n '],
    ['a structure that is an array', '[{}]'],
    ['a structure that is not JSON', '{"a":}'],
    ['a record that is not an object', `{}${REGISTER_SEPARATOR}${RECORD_SEPARATOR}1${formatEndMark(1)}`],
    ['a record that is not JSON', `{}${REGISTER_SEPARATOR}${RECORD_SEPARATOR}{a}${formatEndMark(1)}`],
    ['a line break inside a string', `{"a":"\n"}`],
    ['invalid UTF-8', Buffer.concat([Buffer.from('{"a":"'), Buffer.from([0xc3, 0x28]), Buffer.from('"}')])],
  ])('rejects %s', async (_name, input) => {
    const error = await readError(input);
    expect(error).toBeInstanceOf(RegisterStreamFormatError);
    expect(error).toMatchObject({ httpStatusCode: 400, isPublic: true });
  });

  it('stops reading at a broken record instead of collecting the rest of the file', async () => {
    let pulled = 0;
    async function* source() {
      yield Buffer.from(`{}${REGISTER_SEPARATOR}${RECORD_SEPARATOR}{"a":1`);
      for (; pulled < 100; pulled++) yield Buffer.from(`${RECORD_SEPARATOR}{"a":1}`);
    }
    await expect(async () => {
      for await (const item of readRegisterStream(source())) expect(item.type).toBeDefined();
    }).rejects.toThrow('Import file is damaged: record 1 is not valid JSON.');
    expect(pulled).toBe(0);
  });

  it.each([
    `{"secret-value":secret}`,
    `{}${REGISTER_SEPARATOR}${RECORD_SEPARATOR}{"a":"secret-value",}${formatEndMark(1)}`,
    `{}secret-value`,
    `{}${REGISTER_SEPARATOR}secret-value`,
    `{}${REGISTER_SEPARATOR}${END_SEPARATOR}{"records":"secret-value"}`,
    `${makeFile()}secret-value`,
  ])('keeps file content out of the error message', async (input) => {
    // The reader rejects with an Error; its message is what reaches the caller.
    const { message } = (await readError(input)) as Error;
    expect(message).toMatch(/^Import file is damaged: .+\.$/);
    expect(message).not.toContain('secret');
  });

  it('passes an error of the source through unchanged', async () => {
    const sourceError = new Error('disk failure');
    async function* source() {
      yield Buffer.from(`{}${REGISTER_SEPARATOR}`);
      throw sourceError;
    }
    await expect(async () => {
      for await (const item of readRegisterStream(source())) expect(item.type).toBe('structure');
    }).rejects.toBe(sourceError);
  });
});
