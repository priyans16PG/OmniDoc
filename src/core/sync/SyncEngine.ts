/**
 * OmniDoc — src/core/sync/SyncEngine.ts
 *
 * The background sync workflow from the product spec, as a fire-and-forget
 * queue:
 *
 *   1. Self-heal — records stuck in 'syncing' (e.g. the app died mid-upload)
 *      are reset to 'pending' on boot.
 *   2. Drain — 'pending' records are uploaded ONE AT A TIME (gentle on
 *      battery/network, trivially correct). Each file:
 *        pending → syncing → success (driveFileId stored)
 *                          ↘ failed  (syncError stored)
 *   3. Auth — one access token per pass (getFreshAccessToken). A 401/403
 *      triggers a silent re-sign-in and exactly one retry before the file
 *      is marked 'failed'.
 *   4. No session? The pass is a no-op — files stay 'pending' (never
 *      'failed'; a missing login is not an upload failure).
 *
 * The engine never blocks the UI: every step is async and the only UI
 * coupling is patching records via useDocStore.applyPatch.
 */
import { listRecords } from '../files/FileRepository';
import type { FileRecord } from '../files/types';
import { getFreshAccessToken, restoreSessionSilently } from '../auth/GoogleAuthService';
import { DriveError, uploadFileToDrive } from './DriveClient';
import { useDocStore } from '../../store/useDocStore';
import { useSyncStore } from '../../store/useSyncStore';

/** Guards against overlapping passes (boot + import + manual can collide). */
let isSyncPassRunning = false;

/**
 * Set when a sync is requested WHILE a pass is already running — the running
 * pass drained a snapshot, so the request must trigger a follow-up pass
 * after it finishes (otherwise a mid-pass "Retry" tap would be dropped).
 */
let followUpRequested = false;

/** Debounce handle for `notifyNewPendingFile`. */
let importTriggerTimer: ReturnType<typeof setTimeout> | null = null;

/** Boots the engine (called once from App.tsx). Non-blocking by design. */
export function startSyncEngine(): void {
  resetStaleSyncing();
  // Surface a saved session on boot (spec: signInSilently for refreshes)…
  void restoreSessionSilently().then(signedIn => {
    // …and drain whatever was left queued from the last run, after a short
    // delay so app start-up (first paint, navigation) is never competed with.
    if (signedIn) {
      setTimeout(() => void syncAllPending(), 3_000);
    }
  });
}

/**
 * Called after a document is intercepted/imported with syncStatus 'pending'
 * — debounce-batched so a burst of imports results in ONE sync pass.
 */
export function notifyNewPendingFile(): void {
  if (importTriggerTimer !== null) {
    clearTimeout(importTriggerTimer);
  }
  importTriggerTimer = setTimeout(() => {
    importTriggerTimer = null;
    syncNow();
  }, 2_000);
}

/**
 * Manual "Sync now" / per-file "Retry" entry point for the UI. Safe to call
 * mid-pass: the request is honoured by a follow-up pass.
 */
export function syncNow(): void {
  if (isSyncPassRunning) {
    followUpRequested = true;
    return;
  }
  void syncAllPending();
}

/**
 * Crash self-heal: 'syncing' is a TRANSIENT state — if it survives a process
 * death, the upload is neither running nor done, so put the file back in the
 * queue. Cheap (MMKV, synchronous) — safe on every boot. Exported so tests
 * can exercise the healing path directly.
 */
export function resetStaleSyncing(): void {
  const stale = listRecords().filter(record => record.syncStatus === 'syncing');
  for (const record of stale) {
    useDocStore.getState().applyPatch(record.id, { syncStatus: 'pending' });
  }
}

/**
 * Requeues records whose last failure was a TRANSIENT network error. The
 * native module prefixes every such failure with "Network error", so the
 * prefix doubles as the machine-readable marker (kept in one place — see
 * DriveUploadModule.kt). Auth/HTTP errors are NOT retried automatically:
 * they need the user to look at the reason first.
 */
export function requeueTransientFailures(): void {
  const transient = listRecords().filter(
    record =>
      record.syncStatus === 'failed' &&
      record.syncError !== undefined &&
      record.syncError.startsWith('Network error'),
  );
  for (const record of transient) {
    useDocStore.getState().applyPatch(record.id, { syncStatus: 'pending' });
  }
}

/** Drains the pending queue. Returns early if a pass is already running. */
export async function syncAllPending(): Promise<void> {
  if (isSyncPassRunning) {
    return;
  }
  isSyncPassRunning = true;
  useSyncStore.getState().setUploading(true);

  try {
    // Self-heal on EVERY pass (not only boot): Metro reloads and backgrounded
    // kills can leave 'syncing' residue at any time. Network failures are
    // also requeued — they are transient by nature (mobile data!), unlike
    // auth/HTTP errors which need a human decision.
    resetStaleSyncing();
    requeueTransientFailures();

    // One token per pass — Drive accepts it for hours; per-file refreshes
    // would triple the round-trips.
    let accessToken = await getFreshAccessToken();
    if (accessToken === null) {
      // Not signed in (or not configured): leave everything 'pending'.
      return;
    }

    // Snapshot the queue ONCE per pass; files imported mid-pass are picked
    // up by the next trigger. Prevents an unbounded loop when uploads fail
    // fast while new files keep arriving.
    const queue: FileRecord[] = listRecords().filter(
      record => record.syncStatus === 'pending',
    );

    for (const record of queue) {
      accessToken = await uploadOne(record, accessToken);
      useSyncStore.getState().markSyncPassDone();
    }
  } finally {
    isSyncPassRunning = false;
    useSyncStore.getState().setUploading(false);
    // Honour a request that arrived while this pass was draining.
    if (followUpRequested) {
      followUpRequested = false;
      setTimeout(() => void syncAllPending(), 250);
    }
  }
}

/**
 * Uploads a single record. Returns the (possibly refreshed) access token so
 * the loop keeps using fresh credentials.
 */
async function uploadOne(
  record: FileRecord,
  accessToken: string,
): Promise<string> {
  // Belt-and-suspenders: a record that already has a Drive id was uploaded
  // before — never upload the same file twice (the store-level dedup should
  // make this unreachable, but the cost of a duplicate backup is silent
  // data confusion on the user's Drive).
  if (record.driveFileId !== undefined) {
    useDocStore.getState().applyPatch(record.id, { syncStatus: 'success' });
    return accessToken;
  }

  useDocStore.getState().applyPatch(record.id, { syncStatus: 'syncing' });

  try {
    const result = await uploadFileToDrive(accessToken, record);
    useDocStore.getState().applyPatch(record.id, {
      syncStatus: 'success',
      driveFileId: result.driveFileId,
      // Clear a previous failure reason on success.
      syncError: undefined,
      modifiedAt: Date.now(),
    });
    return accessToken;
  } catch (err) {
    if (err instanceof DriveError && err.code === 'AUTH_EXPIRED') {
      // One silent refresh + one retry before declaring failure.
      const refreshed = await getFreshAccessToken();
      if (refreshed !== null) {
        try {
          const retry = await uploadFileToDrive(refreshed, record);
          useDocStore.getState().applyPatch(record.id, {
            syncStatus: 'success',
            driveFileId: retry.driveFileId,
            syncError: undefined,
            modifiedAt: Date.now(),
          });
          return refreshed;
        } catch (retryErr) {
          markFailed(record.id, retryErr);
          return refreshed;
        }
      }
      markFailed(record.id, err);
      return accessToken;
    }

    markFailed(record.id, err);
    return accessToken;
  }
}

function markFailed(fileId: string, err: unknown): void {
  const message =
    err instanceof Error ? err.message : 'Unknown error during upload';
  useDocStore.getState().applyPatch(fileId, {
    syncStatus: 'failed',
    syncError: message,
  });
}
