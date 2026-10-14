/**
 * Unified thumbnail dispatcher tests — one preview pipeline per format:
 *   pdf → page render; text family → JS read + StaticLayout draw;
 *   docx → mammoth HTML → text draw; spreadsheet → SheetJS → grid draw;
 *   Apple iWork → embedded QuickLook PDF → page render; images need none.
 */
import { NativeModules } from 'react-native';
import * as XLSX from 'xlsx';
import * as RNFS from '@dr.pogodin/react-native-fs';
import { saveRecord, listRecords } from '../src/core/files/FileRepository';
import { omnidocMmkv } from '../src/core/storage/mmkv';
import {
  ensureMissingThumbnails,
  generateThumbnail,
} from '../src/core/thumbs/ThumbnailService';
import type { FileRecord, FileKind } from '../src/core/files/types';

const mockFs = RNFS as any;

const native = {
  renderPdfThumbnail: jest.fn(),
  renderTextThumbnail: jest.fn(),
  renderGridThumbnail: jest.fn(),
  extractDocument: jest.fn(),
  extractQuickLookPdf: jest.fn(),
};

function makeRecord(kind: FileKind, name: string, overrides: Partial<FileRecord> = {}): FileRecord {
  return {
    id: `rec-${Math.random().toString(36).slice(2, 8)}`,
    name,
    path: `/mock/documents/omnidoc/files/${name}`,
    kind,
    mimeType: 'application/octet-stream',
    sizeBytes: 10,
    createdAt: 1,
    modifiedAt: 1,
    source: 'import',
    syncStatus: 'pending',
    ...overrides,
  };
}

beforeAll(() => {
  (NativeModules as any).PdfComposer = native;
});

beforeEach(() => {
  omnidocMmkv.clearAll();
  mockFs.__clearMockFiles();
  for (const fn of Object.values(native)) {
    fn.mockReset();
  }
  native.renderPdfThumbnail.mockImplementation(async (_p: string, out: string) => out);
  native.renderTextThumbnail.mockImplementation(async (_t: string, out: string) => out);
  native.renderGridThumbnail.mockImplementation(async (_r: string, out: string) => out);
  native.extractDocument.mockResolvedValue(
    JSON.stringify({ type: 'doc', paragraphs: ['Para one', 'Para two'] }),
  );
  native.extractQuickLookPdf.mockImplementation(async (_p: string, out: string) => out);
});

test('pdf records render their first page', async () => {
  const record = makeRecord('pdf', 'Doc.pdf');
  mockFs.__mockFiles.set(record.path, '%PDF bytes');
  const thumb = await generateThumbnail(record);
  expect(thumb).toBe(`/mock/documents/omnidoc/thumbs/${record.id}.jpg`);
  expect(native.renderPdfThumbnail).toHaveBeenCalledWith(record.path, thumb, 400);
});

test('plain-text records read their bytes and draw a text preview', async () => {
  const record = makeRecord('document', 'Notes.md');
  mockFs.__mockFiles.set(record.path, '# Hello\nBody line');
  const thumb = await generateThumbnail(record);
  expect(thumb).toBe(`/mock/documents/omnidoc/thumbs/${record.id}.jpg`);
  expect(native.renderTextThumbnail).toHaveBeenCalledWith(
    expect.stringContaining('Body line'),
    thumb,
    400,
  );
});

test('odt records extract structured paragraphs natively before drawing', async () => {
  const record = makeRecord('document', 'Notes.odt');
  mockFs.__mockFiles.set(record.path, 'PK zip bytes');
  native.extractDocument.mockResolvedValueOnce(
    JSON.stringify({ type: 'doc', paragraphs: ['Para one', 'Para two'] }),
  );
  const thumb = await generateThumbnail(record);
  expect(native.extractDocument).toHaveBeenCalledWith(record.path, 200_000);
  expect(thumb).not.toBeNull();
});

test('xlsx records parse through SheetJS and render a real grid thumbnail', async () => {
  const record = makeRecord('spreadsheet', 'Sales.xlsx');
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet([
      ['Item', 'Qty'],
      ['Pen', '10'],
    ]),
  );
  // The real binary goes into the mock FS (Buffer → readFile base64 works).
  mockFs.__mockFiles.set(record.path, Buffer.from(XLSX.write(workbook, { type: 'base64', bookType: 'xlsx' }), 'base64'));

  const thumb = await generateThumbnail(record);

  expect(thumb).not.toBeNull();
  expect(native.renderGridThumbnail).toHaveBeenCalledWith(
    JSON.stringify([
      ['Item', 'Qty'],
      ['Pen', '10'],
    ]),
    thumb,
    400,
  );
});

test('pptx records draw their first slide as the preview', async () => {
  const record = makeRecord('presentation', 'Deck.pptx');
  mockFs.__mockFiles.set(record.path, 'PK zip bytes');
  native.extractDocument.mockResolvedValue(
    JSON.stringify({
      type: 'slides',
      slides: [{ title: 'Intro', body: 'Welcome to the deck' }],
    }),
  );

  const thumb = await generateThumbnail(record);

  expect(native.renderTextThumbnail).toHaveBeenCalledWith(
    expect.stringContaining('Intro'),
    thumb,
    400,
  );
});

test('Apple iWork files extract their QuickLook PDF and render it', async () => {
  const record = makeRecord('document', 'Deck.pages');
  mockFs.__mockFiles.set(record.path, 'PK zip bytes');
  const thumb = await generateThumbnail(record);
  expect(native.extractQuickLookPdf).toHaveBeenCalledWith(record.path, expect.stringContaining('quicklook.pdf'));
  expect(native.renderPdfThumbnail).toHaveBeenCalledWith(expect.stringContaining('quicklook.pdf'), thumb, 400);
});

test('decodable images need no generated preview', async () => {
  const record = makeRecord('image', 'Pic.png');
  mockFs.__mockFiles.set(record.path, 'pngbytes');
  expect(await generateThumbnail(record)).toBeNull();
  expect(native.renderPdfThumbnail).not.toHaveBeenCalled();
});

test('failures are cosmetic — null instead of throw', async () => {
  const record = makeRecord('pdf', 'Broken.pdf');
  mockFs.__mockFiles.set(record.path, '%PDF bytes');
  native.renderPdfThumbnail.mockRejectedValueOnce(new Error('render failed'));
  expect(await generateThumbnail(record)).toBeNull();
});

test('ensureMissingThumbnails sweeps every non-image record lacking a preview', async () => {
  const doc = makeRecord('document', 'A.txt');
  const sheet = makeRecord('spreadsheet', 'B.xlsx');
  const image = makeRecord('image', 'C.png');
  const done = makeRecord('pdf', 'D.pdf', {
    thumbnailPath: '/mock/documents/omnidoc/thumbs/done.jpg',
  });
  for (const r of [doc, sheet, image, done]) {
    saveRecord(r);
    mockFs.__mockFiles.set(r.path, 'bytes');
  }
  // The xlsx goes down the SheetJS path — its parse reads real bytes.
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['a', 'b']]));
  mockFs.__mockFiles.set(sheet.path, Buffer.from(XLSX.write(workbook, { type: 'base64', bookType: 'xlsx' }), 'base64'));

  const rendered: string[] = [];
  await ensureMissingThumbnails((id, _path) => rendered.push(id));

  // A.txt (text) + B.xlsx (SheetJS) render; the decodable image needs no
  // preview; `done` already has one.
  expect(rendered).toHaveLength(2);
  expect(rendered).not.toContain('done');
  expect(rendered).not.toContain(image.id);
});
