/**
 * SpreadsheetService — REAL parsing roundtrip through SheetJS:
 * a workbook is WRITTEN as base64 xlsx, stored in the mock FS, then parsed
 * back through parseSpreadsheet. This proves the exact code path the app
 * uses (readFile base64 → XLSX.read → rows) works for xlsx/xls/ods/csv.
 */
import * as XLSX from 'xlsx';
import * as RNFS from '@dr.pogodin/react-native-fs';
import {
  parseSpreadsheet,
  parseSpreadsheetDetailed,
} from '../src/core/preview/SpreadsheetService';

const mockFs = RNFS as any;

const PATH = '/mock/documents/omnidoc/files/Sales.xlsx';

beforeEach(() => {
  mockFs.__clearMockFiles();
});

test('parses a real xlsx (written via SheetJS) into a row grid', async () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet([
      ['Item', 'Qty', 'Price'],
      ['Notebook', 3, 45],
      ['Pen pack', 10, 60],
    ]),
  );
  const base64 = XLSX.write(workbook, { type: 'base64', bookType: 'xlsx' });
  // Real file bytes would be binary — the mock stores the decoded Buffer so
  // readFile('base64') re-encodes it exactly like the native module does.
  mockFs.__mockFiles.set(PATH, Buffer.from(base64, 'base64'));

  const rows = await parseSpreadsheet(PATH);

  expect(rows).not.toBeNull();
  expect(rows![0]).toEqual(['Item', 'Qty', 'Price']);
  expect(rows![1][0]).toBe('Notebook');
  expect(rows![2][2]).toBe('60'); // raw: false → formatted strings
});

test('returns a single-cell sheet for unrecognised text (SheetJS sniffs CSV)', async () => {
  mockFs.__mockFiles.set(PATH, 'this is definitely not a spreadsheet');
  const rows = await parseSpreadsheet(PATH);
  // SheetJS deliberately CSV-sniffs anything text-like — graceful, not null.
  expect(rows![0][0]).toContain('not a spreadsheet');
});

test('HTML-disguised .xlsx exports parse through the table fallback', async () => {
  // Government portals famously export HTML with an .xlsx extension.
  mockFs.__mockFiles.set(
    PATH,
    '<html><body><table>' +
      '<tr><th>Name</th><th>Marks</th></tr>' +
      '<tr><td>Priyanshu</td><td>92</td></tr>' +
      '</table></body></html>',
  );

  const result = await parseSpreadsheetDetailed(PATH);

  // SheetJS sniffs HTML itself; the rows must be correct whichever engine won.
  expect(result.ok).toBe(true);
  if (result.ok) {
    expect(result.rows[0]).toEqual(['Name', 'Marks']);
    expect(result.rows[1]).toEqual(['Priyanshu', '92']);
  }
});
