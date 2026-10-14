/**
 * OmniDoc — src/core/files/fileMeta.ts
 *
 * Filename → metadata inference, driven by ONE table (SUPPORTED_FORMATS):
 * every supported extension declares its FileKind, IANA mime type and whether
 * the bytes are plain text (renderable by the in-app text preview).
 *
 * Adding a format = adding a row here (+ a manifest <data> mime line when it
 * should be openable from other apps).
 */
import type { FileKind, FileSource } from './types';

export interface FormatInfo {
  kind: FileKind;
  mimeType: string;
  /** true when the bytes are plain text → in-app text preview works. */
  text?: boolean;
}

export const SUPPORTED_FORMATS: Record<string, FormatInfo> = {
  // --- PDF -----------------------------------------------------------------
  pdf: { kind: 'pdf', mimeType: 'application/pdf' },

  // --- Word processing -----------------------------------------------------
  docx: {
    kind: 'document',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  doc: { kind: 'document', mimeType: 'application/msword' },
  txt: { kind: 'document', mimeType: 'text/plain', text: true },
  rtf: { kind: 'document', mimeType: 'application/rtf', text: true },
  odt: { kind: 'document', mimeType: 'application/vnd.oasis.opendocument.text' },
  pages: { kind: 'document', mimeType: 'application/vnd.apple.pages' },
  /** XML Forms Architecture — interactive government/corporate form data. */
  xfa: { kind: 'document', mimeType: 'application/xml', text: true },
  /** China's Open Fixed-layout Document (official e-invoices). */
  ofd: { kind: 'document', mimeType: 'application/ofd' },
  md: { kind: 'document', mimeType: 'text/markdown', text: true },

  // --- Spreadsheets --------------------------------------------------------
  xlsx: {
    kind: 'spreadsheet',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
  xls: { kind: 'spreadsheet', mimeType: 'application/vnd.ms-excel' },
  csv: { kind: 'spreadsheet', mimeType: 'text/csv', text: true },
  ods: {
    kind: 'spreadsheet',
    mimeType: 'application/vnd.oasis.opendocument.spreadsheet',
  },
  numbers: { kind: 'spreadsheet', mimeType: 'application/vnd.apple.numbers' },

  // --- Presentations -------------------------------------------------------
  pptx: {
    kind: 'presentation',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  },
  ppt: { kind: 'presentation', mimeType: 'application/vnd.ms-powerpoint' },
  key: { kind: 'presentation', mimeType: 'application/vnd.apple.keynote' },
  odp: {
    kind: 'presentation',
    mimeType: 'application/vnd.oasis.opendocument.presentation',
  },

  // --- E-books -------------------------------------------------------------
  epub: { kind: 'ebook', mimeType: 'application/epub+zip' },
  mobi: { kind: 'ebook', mimeType: 'application/x-mobipocket-ebook' },

  // --- Web / code ----------------------------------------------------------
  html: { kind: 'code', mimeType: 'text/html', text: true },
  htm: { kind: 'code', mimeType: 'text/html', text: true },
  css: { kind: 'code', mimeType: 'text/css', text: true },
  js: { kind: 'code', mimeType: 'application/javascript', text: true },
  json: { kind: 'code', mimeType: 'application/json', text: true },
  xml: { kind: 'code', mimeType: 'application/xml', text: true },

  // --- Design / vector -----------------------------------------------------
  svg: { kind: 'design', mimeType: 'image/svg+xml' },
  ai: { kind: 'design', mimeType: 'application/illustrator' },
  psd: { kind: 'design', mimeType: 'image/vnd.adobe.photoshop' },

  // --- Images --------------------------------------------------------------
  png: { kind: 'image', mimeType: 'image/png' },
  jpg: { kind: 'image', mimeType: 'image/jpeg' },
  jpeg: { kind: 'image', mimeType: 'image/jpeg' },
  gif: { kind: 'image', mimeType: 'image/gif' },
  webp: { kind: 'image', mimeType: 'image/webp' },
  bmp: { kind: 'image', mimeType: 'image/bmp' },
  heic: { kind: 'image', mimeType: 'image/heic' },
  heif: { kind: 'image', mimeType: 'image/heif' },
  tiff: { kind: 'image', mimeType: 'image/tiff' },
};

/**
 * Extensions Android's BitmapFactory can decode directly → previewable via
 * <Image>. TIFF/SVG/AI/PSD are recognised + synced but not natively decodable.
 */
export const RENDERABLE_IMAGE_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'bmp',
  'heic',
  'heif',
]);

const IMAGE_EXTENSIONS = new Set(
  Object.entries(SUPPORTED_FORMATS)
    .filter(([, info]) => info.kind === 'image')
    .map(([ext]) => ext),
);
const DOCUMENT_EXTENSIONS = new Set(
  Object.entries(SUPPORTED_FORMATS)
    .filter(([, info]) => info.kind === 'document')
    .map(([ext]) => ext),
);

/** Best-effort mime table — only formats OmniDoc actually routes somewhere. */
const MIME_BY_EXTENSION: Record<string, string> = Object.fromEntries(
  Object.entries(SUPPORTED_FORMATS).map(([ext, info]) => [ext, info.mimeType]),
);

/** Lowercase extension of a filename ('' when there is none). */
export function getExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(dot + 1).toLowerCase() : '';
}

/** Coarse kind used for list icons and Reader routing. */
export function kindFromFileName(fileName: string): FileKind {
  return SUPPORTED_FORMATS[getExtension(fileName)]?.kind ?? 'unknown';
}

/** Best-effort mime type; 'application/octet-stream' when unknown. */
export function guessMimeType(fileName: string): string {
  return MIME_BY_EXTENSION[getExtension(fileName)] ?? 'application/octet-stream';
}

/** true when the file's bytes are plain text → in-app text preview works. */
export function isTextFile(fileName: string): boolean {
  return SUPPORTED_FORMATS[getExtension(fileName)]?.text === true;
}

/** true when <Image> can decode this image extension on Android. */
export function isRenderableImage(fileName: string): boolean {
  return RENDERABLE_IMAGE_EXTENSIONS.has(getExtension(fileName));
}

/**
 * ZIP-based document containers whose human-readable text can be extracted
 * natively (see PdfComposerModule.extractZipText) → readable in-app AND
 * previewable in the list.
 */
export function isZipExtractableText(fileName: string): boolean {
  return ZIP_EXTRACTABLE_TEXT_EXTENSIONS.has(getExtension(fileName));
}

/**
 * Apple Pages/Numbers/Keynote embed a QuickLook PDF preview that we extract
 * and render with the regular PDF viewer.
 */
export function isAppleQuickLook(fileName: string): boolean {
  return APPLE_QUICKLOOK_EXTENSIONS.has(getExtension(fileName));
}

const ZIP_EXTRACTABLE_TEXT_EXTENSIONS = new Set([
  'docx',
  'pptx',
  'xlsx',
  'odt',
  'ods',
  'odp',
  'epub',
  'ofd',
]);
const APPLE_QUICKLOOK_EXTENSIONS = new Set(['pages', 'numbers', 'key']);

/**
 * How the Reader and thumbnail pipeline should render this file. One lookup
 * drives everything — no scattered per-extension checks in the UI.
 */
export type PreviewStrategy =
  | { type: 'pdf' }
  | { type: 'image' }
  | { type: 'text' }
  | { type: 'docx' }
  | { type: 'doc' }
  | { type: 'sheet' }
  | { type: 'slides' }
  | { type: 'quicklook' }
  | { type: 'none' };

export function previewStrategy(fileName: string): PreviewStrategy {
  const ext = getExtension(fileName);
  const info = SUPPORTED_FORMATS[ext];
  if (info === undefined) {
    return { type: 'none' };
  }
  // Apple iWork MUST be checked first: it classifies as kind 'document' but
  // renders through its embedded QuickLook PDF, not text extraction.
  if (APPLE_QUICKLOOK_EXTENSIONS.has(ext)) {
    return { type: 'quicklook' };
  }
  switch (info.kind) {
    case 'pdf':
      return { type: 'pdf' };
    case 'image':
      return RENDERABLE_IMAGE_EXTENSIONS.has(ext) ? { type: 'image' } : { type: 'none' };
    case 'code':
      return { type: 'text' };
    case 'document':
      // DOCX renders through mammoth; plain-text docs render as text;
      // everything else (ODT, PAGES, XFA, OFD) uses extraction.
      if (ext === 'docx') {
        return { type: 'docx' };
      }
      return info.text === true ? { type: 'text' } : { type: 'doc' };
    case 'spreadsheet':
      // ALL spreadsheet formats parse through SheetJS — including legacy .xls
      // and HTML-disguised exports. No extraction needed.
      return { type: 'sheet' };
    case 'presentation':
      return { type: 'slides' };
    case 'ebook':
      return ext === 'epub' ? { type: 'doc' } : { type: 'none' };
    default:
      return { type: 'none' };
  }
}

/** Human labels for the card detail chips. */
const KIND_LABELS: Record<FileKind, string> = {
  pdf: 'PDF document',
  image: 'Image',
  document: 'Document',
  spreadsheet: 'Spreadsheet',
  presentation: 'Presentation',
  ebook: 'E-book',
  code: 'Code file',
  design: 'Design file',
  unknown: 'File',
};

const SOURCE_LABELS: Record<FileSource, string> = {
  import: 'Imported',
  scan: 'Scanned',
  seed: 'Sample',
};

export function kindLabel(kind: FileKind): string {
  return KIND_LABELS[kind];
}

export function sourceLabel(source: FileSource): string {
  return SOURCE_LABELS[source];
}

/**
 * Splits a filename into the editable STEM and the LOCKED extension for the
 * rename UI ("Report.pdf" → stem "Report", extension ".pdf").
 * A leading dot is part of the stem (".hidden" is a name, not an extension).
 */
export function splitFileName(fileName: string): { stem: string; extension: string } {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0) {
    return { stem: fileName, extension: '' };
  }
  return { stem: fileName.slice(0, dot), extension: fileName.slice(dot) };
}
