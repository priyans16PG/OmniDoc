/**
 * fileMeta — the SUPPORTED_FORMATS contract: recognition, mime, labels,
 * text-preview routing and the stem/extension split for the rename UI.
 */
import {
  getExtension,
  guessMimeType,
  isRenderableImage,
  isTextFile,
  kindFromFileName,
  kindLabel,
  sourceLabel,
  splitFileName,
} from '../src/core/files/fileMeta';

describe('supported formats', () => {
  test('word-processing formats classify as documents', () => {
    for (const ext of ['docx', 'doc', 'txt', 'rtf', 'odt', 'pages', 'md', 'xfa', 'ofd']) {
      expect(kindFromFileName(`file.${ext}`)).toBe('document');
    }
    expect(guessMimeType('file.docx')).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    expect(guessMimeType('notes.md')).toBe('text/markdown');
    expect(guessMimeType('form.ofd')).toBe('application/ofd');
  });

  test('spreadsheet formats classify as spreadsheets', () => {
    for (const ext of ['xlsx', 'xls', 'csv', 'ods', 'numbers']) {
      expect(kindFromFileName(`sheet.${ext}`)).toBe('spreadsheet');
    }
    expect(guessMimeType('data.csv')).toBe('text/csv');
  });

  test('presentation formats classify as presentations', () => {
    for (const ext of ['pptx', 'ppt', 'key', 'odp']) {
      expect(kindFromFileName(`deck.${ext}`)).toBe('presentation');
    }
  });

  test('e-book formats classify as e-books', () => {
    expect(kindFromFileName('book.epub')).toBe('ebook');
    expect(guessMimeType('book.epub')).toBe('application/epub+zip');
    expect(kindFromFileName('classic.mobi')).toBe('ebook');
  });

  test('web/code formats classify as code files', () => {
    for (const ext of ['html', 'htm', 'css', 'js', 'json', 'xml']) {
      expect(kindFromFileName(`app.${ext}`)).toBe('code');
    }
  });

  test('design formats classify as design files', () => {
    for (const ext of ['svg', 'ai', 'psd']) {
      expect(kindFromFileName(`art.${ext}`)).toBe('design');
    }
    expect(guessMimeType('logo.svg')).toBe('image/svg+xml');
    expect(guessMimeType('art.psd')).toBe('image/vnd.adobe.photoshop');
  });

  test('image formats classify as images', () => {
    for (const ext of ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'heic', 'heif', 'tiff']) {
      expect(kindFromFileName(`pic.${ext}`)).toBe('image');
    }
    expect(guessMimeType('scan.tiff')).toBe('image/tiff');
  });

  test('text-family formats are text-previewable; binaries are not', () => {
    for (const ext of ['txt', 'md', 'csv', 'rtf', 'json', 'xml', 'html', 'css', 'js', 'xfa']) {
      expect(isTextFile(`file.${ext}`)).toBe(true);
    }
    for (const ext of ['pdf', 'docx', 'xlsx', 'pptx', 'epub', 'png', 'psd', 'ofd']) {
      expect(isTextFile(`file.${ext}`)).toBe(false);
    }
  });

  test('renderable image check excludes native-undecodable formats', () => {
    expect(isRenderableImage('photo.png')).toBe(true);
    expect(isRenderableImage('photo.jpg')).toBe(true);
    expect(isRenderableImage('scan.tiff')).toBe(false);
    expect(isRenderableImage('logo.svg')).toBe(false);
    expect(isRenderableImage('art.ai')).toBe(false);
    expect(isRenderableImage('art.psd')).toBe(false);
  });

  test('labels exist for every kind and source', () => {
    expect(kindLabel('pdf')).toBe('PDF document');
    expect(kindLabel('spreadsheet')).toBe('Spreadsheet');
    expect(kindLabel('ebook')).toBe('E-book');
    expect(kindLabel('code')).toBe('Code file');
    expect(kindLabel('design')).toBe('Design file');
    expect(sourceLabel('import')).toBe('Imported');
    expect(sourceLabel('scan')).toBe('Scanned');
    expect(sourceLabel('seed')).toBe('Sample');
  });

  test('unknown extensions degrade to unknown + octet-stream', () => {
    expect(kindFromFileName('file.zzz')).toBe('unknown');
    expect(guessMimeType('file.zzz')).toBe('application/octet-stream');
    expect(getExtension('file.ZIP')).toBe('zip');
  });
});

describe('splitFileName', () => {
  test('splits a normal filename', () => {
    expect(splitFileName('Report.pdf')).toEqual({ stem: 'Report', extension: '.pdf' });
  });

  test('keeps multi-dot stems intact and takes only the last extension', () => {
    expect(splitFileName('Archive.tar.gz')).toEqual({ stem: 'Archive.tar', extension: '.gz' });
  });

  test('treats extension-less names as all-stem', () => {
    expect(splitFileName('NoExt')).toEqual({ stem: 'NoExt', extension: '' });
  });

  test('a leading dot belongs to the stem (hidden files)', () => {
    expect(splitFileName('.hidden')).toEqual({ stem: '.hidden', extension: '' });
  });
});
