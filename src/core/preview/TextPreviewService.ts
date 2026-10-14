/**
 * OmniDoc — src/core/preview/TextPreviewService.ts
 *
 * In-app preview for plain-text formats (txt, md, csv, rtf, json, xml, html,
 * css, js…). Reads the bytes as UTF-8 and truncates very large files at a
 * readable cap — the Reader shows a note when that happens.
 */
import { readFile } from '@dr.pogodin/react-native-fs';

/** Characters shown before the preview is cut with a truncation note. */
export const MAX_PREVIEW_CHARS = 200_000;
/** Files bigger than this are not pulled into memory at all. */
export const MAX_TEXT_FILE_BYTES = 8 * 1024 * 1024;

export interface TextPreviewResult {
  text: string;
  truncated: boolean;
}

/**
 * Reads a text file for preview.
 * @returns null when the file is missing/unreadable or too large — the
 *   Reader then shows its placeholder instead.
 */
export async function readTextPreview(
  path: string,
  sizeBytes?: number,
): Promise<TextPreviewResult | null> {
  if (sizeBytes !== undefined && sizeBytes > MAX_TEXT_FILE_BYTES) {
    return null;
  }
  try {
    const raw = await readFile(path, 'utf8');
    if (raw.length > MAX_PREVIEW_CHARS) {
      return { text: raw.slice(0, MAX_PREVIEW_CHARS), truncated: true };
    }
    return { text: raw, truncated: false };
  } catch {
    return null;
  }
}
