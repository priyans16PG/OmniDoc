/**
 * OmniDoc — src/store/useDocStore.ts
 *
 * Zustand store exposing the document list to the UI. It is a thin,
 * observable wrapper over FileRepository (persistence) + Sandbox (file
 * system):
 *
 *   - reads are synchronous (MMKV) so the first render already has data and
 *     `refresh()` never shows a spinner,
 *   - writes always go through the Sandbox (validated, staged copies),
 *   - sync-related patches arrive here from the SyncEngine (Phase 3) via
 *     `applyPatch`, which updates one row instead of re-reading everything.
 */
import { create } from 'zustand';
import {
  deleteRecord,
  listRecords,
  patchRecord,
  saveRecord,
  type RecordPatch,
} from '../core/files/FileRepository';
import {
  SandboxError,
  deleteSandboxFile,
  deleteThumbnail,
  hashSourceFile,
  importFileIntoSandbox,
  peekSourceSize,
  sanitizeFileName,
} from '../core/files/Sandbox';
import { guessMimeType, kindFromFileName } from '../core/files/fileMeta';
import { generateThumbnail } from '../core/thumbs/ThumbnailService';
import type { FileRecord, SyncStatus } from '../core/files/types';
import { createId } from '../utils/id';

export interface DocStoreState {
  /** Mirror of the MMKV index — the single list the UI renders. */
  files: FileRecord[];
  /** True while a file-system operation (import/delete) is in flight. */
  isBusy: boolean;
  /** Human-readable last failure, shown as a dismissible banner. */
  lastError: string | null;

  /** Re-reads the repository into state (used after external mutations). */
  refresh: () => void;
  /**
   * Copies a file into the sandbox and registers it. Returns the new record,
   * or null on failure (with `lastError` populated for the UI).
   *
   * @param syncStatus Initial sync state — 'local' for user-initiated
   *   imports; the interception flow (Phase 2) passes 'pending' so the sync
   *   engine (Phase 3) picks intercepted documents up automatically.
   * @param options.skipDedup When true, content/name dedup is bypassed —
   *   used when the user EXPLICITLY renamed an incoming document (their
   *   rename must win over "same bytes already imported").
   */
  importFile: (
    sourcePath: string,
    suggestedName: string,
    syncStatus?: SyncStatus,
    options?: { skipDedup?: boolean },
  ) => Promise<FileRecord | null>;
  /**
   * Deletes the on-disk file first, then the metadata record. Returns false
   * (and keeps the record) if the file could not be removed.
   */
  removeFile: (id: string) => Promise<boolean>;
  /** Typed patch entry point for the sync engine (Phase 3). */
  applyPatch: (id: string, patch: RecordPatch) => void;
  dismissError: () => void;
}

/** Normalizes any thrown value into a human-readable string for the banner. */
function describeError(err: unknown): string {
  if (err instanceof SandboxError) {
    return `${err.code}: ${err.message}`;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
}

/**
 * Serializes imports. Rapid successive intents (double-tap on a file in
 * another app, share storms) would otherwise race the Sandbox's unique-name
 * check and produce two same-named copies; a promise chain makes every
 * import see the previous one's committed file.
 */
let importQueue: Promise<unknown> = Promise.resolve();

/** One serialized import — the body `importFile` used to run inline. */
async function importOne(
  sourcePath: string,
  suggestedName: string,
  syncStatus: SyncStatus,
  skipDedup: boolean,
  set: (partial: Partial<DocStoreState>) => void,
  get: () => DocStoreState,
): Promise<FileRecord | null> {
  // ------------------------------------------------------------------
  // Dedup: re-opening a file that is ALREADY in the library must not
  // create a second copy (in the list or on Drive).
  //   1. Content identity — same MD5 → same file, whatever its name is
  //      (covers re-downloaded "name (1).pdf" copies).
  //   2. Name + size fallback — for legacy records without a hash.
  // A same-named file with DIFFERENT content/size is a new version and
  // imports normally. Skipped entirely when the user EXPLICITLY renamed
  // the incoming document — their choice wins over dedup.
  // ------------------------------------------------------------------
  // Identity is ALWAYS captured (records carry contentHash for future
  // dedup); matching is skipped when the user explicitly renamed.
  const [sourceSize, sourceHash] = await Promise.all([
    peekSourceSize(sourcePath),
    hashSourceFile(sourcePath),
  ]);
  if (!skipDedup) {
    const files = get().files;
    let existing: FileRecord | undefined;
    if (sourceHash !== null) {
      existing = files.find(file => file.contentHash === sourceHash);
    }
    if (existing === undefined && sourceSize !== null) {
      const safeName = sanitizeFileName(suggestedName);
      existing = files.find(
        file => file.name === safeName && file.sizeBytes === sourceSize,
      );
    }
    if (existing !== undefined) {
      return existing;
    }
  }

  set({ isBusy: true, lastError: null });
  try {
    // 1. Physical copy first — the Sandbox guarantees a complete,
    //    size-verified file or a typed error.
    const imported = await importFileIntoSandbox(sourcePath, suggestedName);

    // 2. Metadata second. New files start as 'local' (user-initiated) or
    //    'pending' (OS-intercepted — queued for the Phase 3 sync engine).
    const now = Date.now();
    const record: FileRecord = {
      id: createId(),
      name: imported.name,
      path: imported.path,
      kind: kindFromFileName(imported.name),
      mimeType: guessMimeType(imported.name),
      sizeBytes: imported.sizeBytes,
      createdAt: now,
      modifiedAt: now,
        source: 'import',
        syncStatus,
        contentHash: sourceHash ?? undefined,
      };
    saveRecord(record);

    // 3. Re-read (cheap, MMKV) so state always mirrors disk truth.
    set({ files: listRecords() });

    // 4. Preview: render the best possible thumbnail for ANY format in the
    //    background and patch the row when it lands (until then the card
    //    shows the kind glyph).
    void generateThumbnail(record).then(thumbPath => {
      if (thumbPath === null) {
        return;
      }
      const next = patchRecord(record.id, { thumbnailPath: thumbPath });
      if (next !== null) {
        set({ files: get().files.map(file => (file.id === record.id ? next : file)) });
      }
    });

    return record;
  } catch (err) {
    set({ lastError: describeError(err) });
    return null;
  } finally {
    set({ isBusy: false });
  }
}

export const useDocStore = create<DocStoreState>()((set, get) => ({
  // Synchronous first paint: MMKV is ready before React mounts, so there is
  // no boot-loading state to fake.
  files: listRecords(),
  isBusy: false,
  lastError: null,

  refresh: () => {
    set({ files: listRecords() });
  },

  importFile: (sourcePath, suggestedName, syncStatus = 'local', options) => {
    const run = importQueue.then(() =>
      importOne(sourcePath, suggestedName, syncStatus, options?.skipDedup === true, set, get),
    );
    // A failed import must not poison the queue for later ones.
    importQueue = run.catch(() => undefined);
    return run;
  },

  removeFile: async id => {
    const record = get().files.find(file => file.id === id);
    if (record === undefined) {
      return false;
    }
    // Policy: file system first, metadata second. A record without its file
    // is a lie to the user; a file without its record is (recoverably) an
    // orphan that Phase 3's consistency sweep can clean up.
    try {
      await deleteSandboxFile(record.path);
      if (record.thumbnailPath !== undefined) {
        // Previews are cosmetic — a failed cleanup must not block deletion.
        await deleteThumbnail(record.thumbnailPath).catch(() => undefined);
      }
    } catch (err) {
      set({ lastError: describeError(err) });
      return false;
    }
    deleteRecord(id);
    set({ files: listRecords() });
    return true;
  },

  applyPatch: (id, patch) => {
    const next = patchRecord(id, patch);
    if (next === null) {
      return;
    }
    // In-place row update: FlatList + memoized FileCard re-render only the
    // affected row when sync statuses change.
    set({ files: get().files.map(file => (file.id === id ? next : file)) });
  },

  dismissError: () => {
    set({ lastError: null });
  },
}));
