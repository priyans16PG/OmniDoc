/**
 * OmniDoc — src/core/files/FileRepository.ts
 *
 * MMKV-backed persistence for FileRecords — think of this as the app's
 * "database layer", with the store keys acting as tables:
 *
 *   files.index        → JSON string[] of record ids (insertion order)
 *   files.record.<id>  → JSON FileRecord
 *
 * Why per-record keys instead of one giant JSON array? The sync engine
 * (Phase 3) patches `syncStatus` on individual records frequently; per-record
 * keys turn that into a tiny O(1) write instead of rewriting the whole index.
 *
 * Ordering is intentionally NOT stored — the repository returns an unordered
 * set and the UI sorts by the user's preference. Metadata is authoritative;
 * the file on disk is verified separately by the Sandbox.
 */
import { omnidocMmkv } from '../storage/mmkv';
import type { FileRecord } from './types';

const INDEX_KEY = 'files.index';

const recordKeyOf = (id: string) => `files.record.${id}`;

/**
 * Fields the sync engine (Phase 3) and import flows are allowed to patch.
 * Restricting the patch surface prevents accidentally overwriting identity
 * fields like `id` or `path` through a loose `Partial<FileRecord>`.
 */
export type RecordPatch = Partial<
  Pick<
    FileRecord,
    'syncStatus' | 'syncError' | 'driveFileId' | 'modifiedAt' | 'thumbnailPath'
  >
>;

/**
 * Narrow runtime validation of a stored record. Guards against schema drift
 * during development and bit-rot/corruption in production: a malformed
 * payload degrades to `null` instead of poisoning the whole list.
 */
function parseRecord(rawJson: string | undefined): FileRecord | null {
  if (rawJson === undefined) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(rawJson);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      typeof (parsed as FileRecord).id === 'string' &&
      typeof (parsed as FileRecord).name === 'string' &&
      typeof (parsed as FileRecord).path === 'string'
    ) {
      return parsed as FileRecord;
    }
    return null;
  } catch {
    return null;
  }
}

/** Reads the ordered id index; an unreadable index reads as empty. */
function readIndex(): string[] {
  try {
    const raw = omnidocMmkv.getString(INDEX_KEY);
    const parsed: unknown = raw === undefined ? [] : JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === 'string')
      : [];
  } catch {
    return [];
  }
}

function writeIndex(ids: string[]): void {
  omnidocMmkv.set(INDEX_KEY, JSON.stringify(ids));
}

/** Fetches a single record, or null when absent/corrupt. */
export function getRecord(id: string): FileRecord | null {
  return parseRecord(omnidocMmkv.getString(recordKeyOf(id)));
}

/**
 * All records. Unsorted — the UI decides ordering.
 * Self-healing: ids whose payloads went missing/corrupt are dropped from the
 * index on read, so one bad write can never permanently wedge the list.
 */
export function listRecords(): FileRecord[] {
  const ids = readIndex();
  const records: FileRecord[] = [];
  const healthyIds: string[] = [];

  for (const id of ids) {
    const record = parseRecord(omnidocMmkv.getString(recordKeyOf(id)));
    if (record !== null) {
      records.push(record);
      healthyIds.push(id);
    } else {
      console.warn(`[FileRepository] Dropping missing/corrupt record: ${id}`);
    }
  }

  if (healthyIds.length !== ids.length) {
    writeIndex(healthyIds);
  }
  return records;
}

/** Inserts or updates a record and makes sure its id is in the index. */
export function saveRecord(record: FileRecord): void {
  omnidocMmkv.set(recordKeyOf(record.id), JSON.stringify(record));
  const ids = readIndex();
  if (!ids.includes(record.id)) {
    ids.push(record.id);
    writeIndex(ids);
  }
}

/** Applies a validated patch; returns the updated record or null if unknown. */
export function patchRecord(id: string, patch: RecordPatch): FileRecord | null {
  const current = getRecord(id);
  if (current === null) {
    return null;
  }
  const next: FileRecord = { ...current, ...patch };
  saveRecord(next);
  return next;
}

/** Deletes a record and its index entry. Safe to call twice. */
export function deleteRecord(id: string): void {
  omnidocMmkv.remove(recordKeyOf(id));
  writeIndex(readIndex().filter(existing => existing !== id));
}

/** Number of records known to the app (index length). */
export function countRecords(): number {
  return readIndex().length;
}
