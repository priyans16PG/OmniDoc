/**
 * OmniDoc — src/core/preview/DocxService.ts
 *
 * REAL DOCX rendering via mammoth (the standard DOCX → HTML converter,
 * browser build — pure JS, works under Hermes). The HTML is rendered with
 * react-native-render-html in the Reader, preserving headings, bold/italic,
 * lists and tables. On any failure the caller falls back to the native
 * plain-text extraction.
 */
import { readFile } from '@dr.pogodin/react-native-fs';
// @ts-ignore — browser bundle ships without types (see src/types/mammoth-browser.d.ts)
import mammoth from 'mammoth/mammoth.browser';
import { base64ToArrayBuffer } from '../../utils/base64';

const MAX_DOCX_BYTES = 20 * 1024 * 1024;

/**
 * Converts a DOCX file to HTML.
 * @returns null when conversion fails — the caller falls back gracefully.
 */
export async function docxToHtml(path: string, sizeBytes?: number): Promise<string | null> {
  if (sizeBytes !== undefined && sizeBytes > MAX_DOCX_BYTES) {
    return null;
  }
  try {
    const base64 = await readFile(path, 'base64');
    const result = await mammoth.convertToHtml({
      arrayBuffer: base64ToArrayBuffer(base64),
    });
    const html = result?.value ?? '';
    return html.trim() === '' ? null : html;
  } catch (err) {
    console.warn(`[Docx] conversion failed for ${path}`, err);
    return null;
  }
}
