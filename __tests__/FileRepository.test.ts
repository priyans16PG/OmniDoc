/**
 * FileRepository CRUD round-trip against the in-memory MMKV mock.
 * Covers save/list/patch/delete plus the self-healing behavior for
 * dangling index entries.
 */
import {
  deleteRecord,
  getRecord,
  listRecords,
  patchRecord,
  saveRecord,
} from '../src/core/files/FileRepository';
import { omnidocMmkv } from '../src/core/storage/mmkv';
import type { FileRecord } from '../src/core/files/types';

let sequence = 0;

function makeRecord(overrides: Partial<FileRecord> = {}): FileRecord {
  sequence += 1;
  return {
    id: `test-${sequence}-${Math.random().toString(36).slice(2, 8)}`,
    name: `Document ${sequence}.pdf`,
    path: `/mock/documents/omnidoc/files/Document ${sequence}.pdf`,
    kind: 'pdf',
    mimeType: 'application/pdf',
    sizeBytes: 1234 * sequence,
    createdAt: 1_700_000_000_000,
    modifiedAt: 1_700_000_000_000 + sequence,
    source: 'import',
    syncStatus: 'local',
    ...overrides,
  };
}

beforeEach(() => {
  omnidocMmkv.clearAll();
});

test('save → list round-trip preserves the record', () => {
  const record = makeRecord();
  saveRecord(record);

  const listed = listRecords();
  expect(listed).toHaveLength(1);
  expect(listed[0]).toEqual(record);
  expect(getRecord(record.id)).toEqual(record);
});

test('save is idempotent — re-saving does not duplicate the index entry', () => {
  const record = makeRecord();
  saveRecord(record);
  saveRecord(record);
  expect(listRecords()).toHaveLength(1);
});

test('patchRecord updates only the patched fields', () => {
  const record = makeRecord();
  saveRecord(record);

  const patched = patchRecord(record.id, {
    syncStatus: 'success',
    driveFileId: 'drive-abc-123',
  });

  expect(patched).not.toBeNull();
  expect(patched!.syncStatus).toBe('success');
  expect(patched!.driveFileId).toBe('drive-abc-123');
  expect(patched!.name).toBe(record.name);
  expect(patched!.sizeBytes).toBe(record.sizeBytes);
});

test('patchRecord on an unknown id returns null', () => {
  expect(patchRecord('nope', { syncStatus: 'failed' })).toBeNull();
});

test('deleteRecord removes both payload and index entry', () => {
  const record = makeRecord();
  saveRecord(record);
  deleteRecord(record.id);

  expect(listRecords()).toHaveLength(0);
  expect(getRecord(record.id)).toBeNull();
  // Safe to call twice.
  expect(() => deleteRecord(record.id)).not.toThrow();
});

test('listRecords self-heals dangling index ids', () => {
  const kept = makeRecord();
  const dangling = makeRecord();
  saveRecord(kept);
  saveRecord(dangling);

  // Simulate corruption: the payload vanished but the index still lists it.
  omnidocMmkv.remove(`files.record.${dangling.id}`);

  const listed = listRecords();
  expect(listed).toHaveLength(1);
  expect(listed[0].id).toBe(kept.id);

  // The index must have been rewritten without the dangling id: a second
  // read stays clean and no warning cascade repeats the repair.
  expect(listRecords()).toHaveLength(1);
});
