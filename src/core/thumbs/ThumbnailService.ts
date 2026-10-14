/**
 * OmniDoc — src/core/thumbs/ThumbnailService.ts
 *
 * Renders list previews for EVERY supported format, dispatched by
 * previewStrategy:
 *   pdf      → native PdfRenderer (page 1 → JPEG)
 *   image    → decodable: no work (the file IS the preview) / else glyph
 *   text     → read bytes in JS → native StaticLayout page draw
 *   doc      → native structured extraction (paragraphs) → text page draw
 *   slides   → native extraction (title/body per slide) → first-slide draw
 *   grid     → native extraction (rows) → native mini-table draw
 *   quicklook→ extract embedded PDF from Apple iWork → page render
 *   none     → glyph fallback (cosmetic — never a record error)
 */
import { NativeModules } from 'react-native';
import { THUMBNAIL_WIDTH } from '../../config/constants';
import { exists } from '@dr.pogodin/react-native-fs';
import {
  getThumbFilePath,
  getTempFilePath,
  removeTempFile,
} from '../files/Sandbox';
import {
  isRenderableImage,
  previewStrategy,
} from '../files/fileMeta';
import { listRecords } from '../files/FileRepository';
import { parseSpreadsheet } from '../preview/SpreadsheetService';
import { docxToHtml } from '../preview/DocxService';
import { readTextPreview } from '../preview/TextPreviewService';
import type { FileRecord } from '../files/types';

interface PdfComposerNativeModule {
  renderPdfThumbnail(pdfPath: string, outPath: string, targetWidth: number): Promise<string>;
  renderTextThumbnail(text: string, outPath: string, targetWidth: number): Promise<string>;
  renderGridThumbnail(rowsJson: string, outPath: string, targetWidth: number): Promise<string>;
  extractDocument(path: string, maxChars: number): Promise<string>;
  extractQuickLookPdf(path: string, outPath: string): Promise<string>;
}

/** Undefined on unsupported platforms (iOS, Jest without override). */
function getComposer(): PdfComposerNativeModule | undefined {
  // No Platform gate — the undefined check IS the platform check (the same
  // pattern as ScannerService; Jest injects mocks by defining the property).
  return NativeModules.PdfComposer as PdfComposerNativeModule | undefined;
}

/** Characters fed to the text-thumbnail renderer. */
const TEXT_THUMB_CHARS = 800;

/** Structured document extraction result (mirrors the native JSON). */
export type ExtractedDocument =
  | { type: 'doc'; paragraphs: string[] }
  | { type: 'slides'; slides: { title: string; body: string }[] }
  | { type: 'grid'; rows: string[][] };

/**
 * Reader helper: structured text for ZIP-based office containers
 * (docx, pptx, xlsx, odt, ods, odp, epub, ofd). Null when unavailable.
 */
export async function extractDocument(
  path: string,
  maxChars: number,
): Promise<ExtractedDocument | null> {
  const composer = getComposer();
  if (composer === undefined) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(await composer.extractDocument(path, maxChars));
    if (typeof parsed === 'object' && parsed !== null && 'type' in parsed) {
      return parsed as ExtractedDocument;
    }
    return null;
  } catch (err) {
    console.warn('[Thumbnails] document extraction failed', err);
    return null;
  }
}

/**
 * Reader helper: extracts the QuickLook PDF embedded in Pages/Numbers/Keynote
 * files into a temp path the PDF view can open. Null when unavailable.
 */
export async function extractQuickLookPdfToTemp(
  recordId: string,
  path: string,
): Promise<string | null> {
  const composer = getComposer();
  if (composer === undefined) {
    return null;
  }
  const outPath = getTempFilePath(`${recordId}-quicklook.pdf`);
  try {
    const result = await composer.extractQuickLookPdf(path, outPath);
    return result === outPath ? outPath : null;
  } catch (err) {
    console.warn('[Thumbnails] QuickLook extraction failed', err);
    return null;
  }
}

/**
 * Renders the best possible preview for any record.
 * @returns the preview path in the thumbs cache, or null (cosmetic fallback).
 */
export async function generateThumbnail(
  record: Pick<FileRecord, 'id' | 'path' | 'name' | 'kind' | 'sizeBytes'>,
): Promise<string | null> {
  const composer = getComposer();
  if (composer === undefined || !(await exists(record.path))) {
    return null;
  }
  const outPath = getThumbFilePath(`${record.id}.jpg`);
  const strategy = previewStrategy(record.name);

  try {
    switch (strategy.type) {
      case 'pdf':
        return await renderPdfPreview(composer, record.path, outPath);

      case 'image':
        // Decodable image — the UI shows the file itself, no thumb needed.
        return null;

      case 'text': {
        const preview = await readTextPreview(record.path, record.sizeBytes);
        if (preview === null || preview.text.trim() === '') {
          return null;
        }
        return await renderTextPreview(composer, preview.text, outPath);
      }

      case 'doc': {
        const doc = await extractDocument(record.path, 200_000);
        if (doc === null || doc.type !== 'doc' || doc.paragraphs.length === 0) {
          return null;
        }
        return await renderTextPreview(composer, doc.paragraphs.join('\n'), outPath);
      }

      case 'slides': {
        const doc = await extractDocument(record.path, 200_000);
        if (doc === null || doc.type !== 'slides' || doc.slides.length === 0) {
          return null;
        }
        const first = doc.slides[0];
        const text = [first.title, first.body].filter(part => part !== '').join('\n');
        return await renderTextPreview(composer, text, outPath);
      }

      case 'sheet': {
        // Spreadsheets parse through SheetJS (real engine) — the grid thumb
        // is a drawn mini-table of the actual cells.
        const rows = await parseSpreadsheet(record.path);
        if (rows === null || rows.length === 0) {
          return null;
        }
        const result = await composer.renderGridThumbnail(
          JSON.stringify(rows),
          outPath,
          THUMBNAIL_WIDTH,
        );
        return result === outPath ? outPath : null;
      }

      case 'docx': {
        // mammoth converts DOCX → HTML; strip tags for the text thumbnail.
        const html = await docxToHtml(record.path, record.sizeBytes);
        if (html === null) {
          return null;
        }
        const text = html
          .replace(/<[^>]*>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (text === '') {
          return null;
        }
        return await renderTextPreview(composer, text, outPath);
      }

      case 'quicklook': {
        const quickLookPdf = getTempFilePath(`${record.id}-quicklook.pdf`);
        const extracted = await composer.extractQuickLookPdf(record.path, quickLookPdf);
        if (extracted !== quickLookPdf) {
          return null;
        }
        const thumb = await renderPdfPreview(composer, quickLookPdf, outPath);
        await removeTempFile(quickLookPdf).catch(() => undefined);
        return thumb;
      }

      default:
        return null;
    }
  } catch (err) {
    console.warn(`[Thumbnails] preview failed for ${record.name}`, err);
    return null;
  }
}

async function renderPdfPreview(
  composer: PdfComposerNativeModule,
  pdfPath: string,
  outPath: string,
): Promise<string | null> {
  const result = await composer.renderPdfThumbnail(pdfPath, outPath, THUMBNAIL_WIDTH);
  return result === outPath ? outPath : null;
}

async function renderTextPreview(
  composer: PdfComposerNativeModule,
  text: string,
  outPath: string,
): Promise<string | null> {
  const result = await composer.renderTextThumbnail(text, outPath, THUMBNAIL_WIDTH);
  return result === outPath ? outPath : null;
}

/**
 * Backfill sweep: renders previews for every record that is missing one
 * (excluding decodable images, which need none). Sequential; each finished
 * preview is reported so the store can patch the row live.
 */
export async function ensureMissingThumbnails(
  onThumbnail: (recordId: string, thumbPath: string) => void,
): Promise<void> {
  const pending = listRecords().filter(
    record =>
      record.thumbnailPath === undefined &&
      previewStrategy(record.name).type !== 'image',
  );
  for (const record of pending) {
    const thumbPath = await generateThumbnail(record);
    if (thumbPath !== null) {
      onThumbnail(record.id, thumbPath);
    }
  }
}

/** Re-exported for the Reader's plain-text path. */
export { readTextPreview, type TextPreviewResult } from '../preview/TextPreviewService';
