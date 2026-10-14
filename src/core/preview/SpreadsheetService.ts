/**
 * OmniDoc — src/core/preview/SpreadsheetService.ts
 *
 * REAL spreadsheet parsing with a layered fallback chain, so a spreadsheet
 * NEVER spins forever:
 *
 *   1. SheetJS (xlsx/xls/ods/csv — the industry engine) on the base64 bytes.
 *   2. HTML-table parse — many portals export ".xlsx" files that are
 *      actually HTML; the table markup is parsed into rows directly.
 *   3. Give up with an explicit result the UI can render as a message
 *      (the Reader may still try the native ZIP-grid extraction).
 */
import * as XLSX from 'xlsx';
import { readFile } from '@dr.pogodin/react-native-fs';

const MAX_ROWS = 500;
const MAX_COLS = 40;

export type SheetParseResult =
  | { ok: true; rows: string[][]; via: 'sheetjs' | 'html' }
  | { ok: false; reason: string };

/** Parses any spreadsheet with the full fallback chain. Never throws. */
export async function parseSpreadsheetDetailed(
  path: string,
): Promise<SheetParseResult> {
  // --- 1. SheetJS on base64 bytes ---------------------------------------
  try {
    const base64 = await readFile(path, 'base64');
    const workbook = XLSX.read(base64, { type: 'base64' });
    const sheetName = workbook.SheetNames[0];
    if (sheetName !== undefined) {
      const rows = XLSX.utils.sheet_to_json<string[]>(workbook.Sheets[sheetName], {
        header: 1,
        raw: false,
        defval: '',
      });
      if (rows.length > 0) {
        return {
          ok: true,
          via: 'sheetjs',
          rows: rows
            .slice(0, MAX_ROWS)
            .map(row => row.slice(0, MAX_COLS).map(cell => String(cell))),
        };
      }
    }
  } catch (err) {
    console.warn('[Spreadsheet] SheetJS parse failed:', err);
  }

  // --- 2. HTML-disguised exports ----------------------------------------
  try {
    const text = await readFile(path, 'utf8');
    const trimmed = text.trimStart();
    if (trimmed.startsWith('<') && /<table/i.test(trimmed)) {
      const rows = parseHtmlTable(trimmed);
      if (rows.length > 0) {
        return { ok: true, via: 'html', rows: rows.slice(0, MAX_ROWS) };
      }
    }
  } catch (err) {
    console.warn('[Spreadsheet] HTML fallback failed:', err);
  }

  return { ok: false, reason: 'No engine could parse this file as a spreadsheet' };
}

/**
 * Back-compat wrapper for the thumbnail pipeline: rows or null.
 */
export async function parseSpreadsheet(path: string): Promise<string[][] | null> {
  const result = await parseSpreadsheetDetailed(path);
  return result.ok ? result.rows : null;
}

/** Minimal HTML table → rows parser (enough for portal exports). */
function parseHtmlTable(html: string): string[][] {
  const rows: string[][] = [];
  const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(html)) !== null && rows.length < MAX_ROWS) {
    const cells: string[] = [];
    const cellRegex = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRegex.exec(rowMatch[1])) !== null && cells.length < MAX_COLS) {
      cells.push(decodeHtmlEntities(stripTags(cellMatch[1])));
    }
    if (cells.some(cell => cell !== '')) {
      rows.push(cells);
    }
  }
  return rows;
}

function stripTags(value: string): string {
  return value.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, code: string) => String.fromCodePoint(Number(code)));
}
