/**
 * OmniDoc — src/store/useSyncStore.ts
 *
 * Engine heartbeat for the UI: while `isUploading` is true the header button
 * shows a spinner, and `lastSyncAt` lets the UI hint when a sync last ran.
 * Per-FILE progress is intentionally NOT here — it is already visible on
 * each row through FileRecord.syncStatus.
 */
import { create } from 'zustand';

interface SyncStoreState {
  /** True while the SyncEngine is draining the pending queue. */
  isUploading: boolean;
  /** Epoch ms of the last completed sync pass (0 = never). */
  lastSyncAt: number;

  setUploading: (isUploading: boolean) => void;
  markSyncPassDone: () => void;
}

export const useSyncStore = create<SyncStoreState>()(set => ({
  isUploading: false,
  lastSyncAt: 0,

  setUploading: isUploading => {
    set({ isUploading });
  },
  markSyncPassDone: () => {
    set({ lastSyncAt: Date.now() });
  },
}));
