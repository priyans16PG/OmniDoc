/**
 * Dedup behaviour of useDocStore.importFile:
 *   - re-importing the same file (same sanitized name + same size) returns
 *     the EXISTING record — no second copy in the list, no second sandbox
 *     file, therefore no second Drive backup;
 *   - a same-named file with a DIFFERENT size is treated as a new version.
 */
import * as RNFS from '@dr.pogodin/react-native-fs';
import { omnidocMmkv } from '../src/core/storage/mmkv';
import { useDocStore } from '../src/store/useDocStore';

const mockFs = RNFS as any;

const SOURCE_PATH = '/mock/documents/omnidoc/tmp/sample-source.pdf';
const CONTENT = '%PDF-1.4 demo bytes';

beforeEach(() => {
  mockFs.__clearMockFiles();
  omnidocMmkv.clearAll();
  mockFs.__mockFiles.set(SOURCE_PATH, CONTENT);
  useDocStore.setState({ files: [], isBusy: false, lastError: null });
});

test('re-importing the same file reuses the existing record', async () => {
  const first = await useDocStore.getState().importFile(SOURCE_PATH, 'Report.pdf');
  expect(first).not.toBeNull();

  const second = await useDocStore.getState().importFile(SOURCE_PATH, 'Report.pdf');

  expect(second).not.toBeNull();
  expect(second!.id).toBe(first!.id);
  expect(useDocStore.getState().files).toHaveLength(1);
});

test('the same CONTENT under a different name still reuses the record', async () => {
  const first = await useDocStore.getState().importFile(SOURCE_PATH, 'Report.pdf');
  expect(first).not.toBeNull();

  // A re-downloaded copy lands under a new name but has identical bytes.
  const copyPath = '/mock/documents/omnidoc/tmp/Report (1).pdf';
  mockFs.__mockFiles.set(copyPath, CONTENT);
  const second = await useDocStore.getState().importFile(copyPath, 'Report (1).pdf');

  expect(second!.id).toBe(first!.id);
  expect(useDocStore.getState().files).toHaveLength(1);
});

test('a different size under the same name imports as a new version', async () => {
  await useDocStore.getState().importFile(SOURCE_PATH, 'Report.pdf');

  mockFs.__mockFiles.set(SOURCE_PATH, CONTENT + ' — edited, now longer');
  const second = await useDocStore.getState().importFile(SOURCE_PATH, 'Report.pdf');

  expect(second).not.toBeNull();
  expect(useDocStore.getState().files).toHaveLength(2);
  // Collision-free naming: the older copy keeps its name, the new one gets "(2)".
  const names = useDocStore.getState().files.map(f => f.name).sort();
  expect(names).toEqual(['Report (2).pdf', 'Report.pdf']);
});

test('the sandbox holds exactly one physical file after a re-open', async () => {
  await useDocStore.getState().importFile(SOURCE_PATH, 'Report.pdf');
  await useDocStore.getState().importFile(SOURCE_PATH, 'Report.pdf');

  const committed = (Array.from(mockFs.__mockFiles.keys()) as string[]).filter(path =>
    path.includes('/files/'),
  );
  expect(committed).toHaveLength(1);
});
