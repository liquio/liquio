import { PDFParse } from 'pdf-parse';

/**
 * Text of a PDF, whitespace collapsed to single spaces.
 * @param buffer PDF file.
 */
async function extractPdfText(buffer: Buffer): Promise<string> {
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const result = await parser.getText({ pageJoiner: '' });
    return result.text.replace(/\s+/g, ' ').trim();
  } finally {
    await parser.destroy();
  }
}

/**
 * Page sizes of a PDF in points.
 * @param buffer PDF file.
 */
async function getPdfPageSizes(buffer: Buffer): Promise<Array<{ width: number; height: number }>> {
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const result = await parser.getInfo({ parsePageInfo: true });
    return (result.pages ?? []).map(({ width, height }) => ({ width, height }));
  } finally {
    await parser.destroy();
  }
}

export { extractPdfText, getPdfPageSizes };
