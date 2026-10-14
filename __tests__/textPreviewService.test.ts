/**
 * Text preview service — truncation cap, graceful failure.
 */
import * as RNFS from '@dr.pogodin/react-native-fs';
import {
  MAX_PREVIEW_CHARS,
  readTextPreview,
} from '../src/core/preview/TextPreviewService';

const mockFs = RNFS as any;

const PATH = '/mock/documents/omnidoc/files/notes.md';

beforeEach(() => {
  mockFs.__clearMockFiles();
});

test('reads a small text file fully', async () => {
  mockFs.__mockFiles.set(PATH, '# Hello\n\nOmniDoc preview body.');
  const result = await readTextPreview(PATH, 30);
  expect(result).toEqual({ text: '# Hello\n\nOmniDoc preview body.', truncated: false });
});

test('truncates very large text files at the preview cap', async () => {
  mockFs.__mockFiles.set(PATH, 'a'.repeat(MAX_PREVIEW_CHARS + 500));
  const result = await readTextPreview(PATH);
  expect(result?.truncated).toBe(true);
  expect(result?.text).toHaveLength(MAX_PREVIEW_CHARS);
});

test('returns null for missing files', async () => {
  expect(await readTextPreview('/mock/documents/omnidoc/files/ghost.txt')).toBeNull();
});

test('returns null when the file exceeds the byte guard', async () => {
  mockFs.__mockFiles.set(PATH, 'a'.repeat(100));
  // sizeBytes comes from the record — a 9 MB text file is not pulled into JS.
  const result = await readTextPreview(PATH, 9 * 1024 * 1024);
  expect(result).toBeNull();
});
