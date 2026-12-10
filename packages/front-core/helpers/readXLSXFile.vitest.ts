import { describe, expect, it, vi } from 'vitest';
import XLSX from 'xlsx';
import readXLSXFile from 'helpers/readXLSXFile';

describe('readXLSXFile', () => {
  it('reads a real workbook into a row array', async () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ['a', 'b'],
      [1, 2]
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    const buffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    const file = new File([buffer], 'a.xlsx');

    expect(await readXLSXFile(file)).toEqual([
      ['a', 'b'],
      [1, 2]
    ]);
  });

  it('parses plain CSV-like content the same way (xlsx auto-detects the format)', async () => {
    const file = new File(['a,b\n1,2'], 'a.csv');
    expect(await readXLSXFile(file)).toEqual([
      ['a', 'b'],
      [1, 2]
    ]);
  });

  describe('CSV fallback when XLSX.read throws', () => {
    const forceFallback = () =>
      vi.spyOn(XLSX, 'read').mockImplementation(() => {
        throw new Error('not a workbook');
      });

    it('detects the comma delimiter', async () => {
      forceFallback();
      expect(await readXLSXFile(new File(['a,b\n1,2'], 'a.csv'))).toEqual([
        ['a', 'b'],
        ['1', '2']
      ]);
    });

    it('detects the semicolon delimiter', async () => {
      forceFallback();
      expect(await readXLSXFile(new File(['a;b\n1;2'], 'a.csv'))).toEqual([
        ['a', 'b'],
        ['1', '2']
      ]);
    });

    it('picks the comma on a delimiter tie in the first row', async () => {
      forceFallback();
      expect(await readXLSXFile(new File(['a;b,c\n1;2,3'], 'a.csv'))).toEqual([
        ['a;b', 'c'],
        ['1;2', '3']
      ]);
    });

    it('preserves UTF-8 content', async () => {
      forceFallback();
      expect(await readXLSXFile(new File(['Назва;Кількість\nЯблуко;3'], 'a.csv'))).toEqual([
        ['Назва', 'Кількість'],
        ['Яблуко', '3']
      ]);
    });

    it('keeps empty rows even with removeEmptyRows', async () => {
      forceFallback();
      expect(await readXLSXFile(new File(['a,b\n\n1,2'], 'a.csv'), { removeEmptyRows: true })).toEqual([
        ['a', 'b'],
        [],
        ['1', '2']
      ]);
    });
  });
});
