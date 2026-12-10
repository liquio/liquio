import { describe, expect, it } from 'vitest';
import csvParse from 'helpers/csvParse';

describe('csvParse', () => {
  it('parses CSV content into rows', async () => {
    const rows = await csvParse('a,b\n1,2\n3,4', { headers: false });
    expect(rows).toEqual([
      ['a', 'b'],
      ['1', '2'],
      ['3', '4']
    ]);
  });

  it('respects a custom delimiter', async () => {
    const rows = await csvParse('a;b\n1;2', { headers: false, delimiter: ';' });
    expect(rows).toEqual([
      ['a', 'b'],
      ['1', '2']
    ]);
  });

  it('returns string arrays with default options', async () => {
    expect(await csvParse('a,b\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2']
    ]);
  });

  it('returns objects keyed by the header row with headers: true', async () => {
    expect(await csvParse('a,b\n1,2', { headers: true })).toEqual([{ a: '1', b: '2' }]);
  });

  it('handles quoted fields, escaped quotes and embedded newlines', async () => {
    expect(await csvParse('"a,1","b ""q"""\n2,3', { headers: false })).toEqual([
      ['a,1', 'b "q"'],
      ['2', '3']
    ]);
    expect(await csvParse('"x\ny",2\n', { headers: false })).toEqual([['x\ny', '2']]);
  });

  it('treats CRLF like LF', async () => {
    expect(await csvParse('a,b\r\n1,2\r\n')).toEqual([
      ['a', 'b'],
      ['1', '2']
    ]);
  });

  it('keeps a blank line as an empty row and ignores the trailing newline', async () => {
    expect(await csvParse('a,b\n\n1,2\n')).toEqual([['a', 'b'], [], ['1', '2']]);
  });

  it('drops empty rows with ignoreEmpty', async () => {
    expect(await csvParse('a,b\n\n1,2\n', { ignoreEmpty: true })).toEqual([
      ['a', 'b'],
      ['1', '2']
    ]);
  });

  it('resolves an empty string to an empty array', async () => {
    expect(await csvParse('')).toEqual([]);
  });

  it('preserves non-ASCII content', async () => {
    expect(await csvParse('Назва;Кількість\nЯблуко;3', { delimiter: ';' })).toEqual([
      ['Назва', 'Кількість'],
      ['Яблуко', '3']
    ]);
  });

  it('does not coerce values to numbers', async () => {
    expect(await csvParse('1,2')).toEqual([['1', '2']]);
  });

  it('rejects on a column count mismatch with headers: true', async () => {
    await expect(csvParse('a,b\n1,2,3', { headers: true })).rejects.toThrow(/column header mismatch/i);
  });
});
