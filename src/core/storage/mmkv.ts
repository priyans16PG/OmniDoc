/**
 * OmniDoc — src/core/storage/mmkv.ts
 *
 * The one MMKV instance for the whole app.
 *
 * Why MMKV instead of AsyncStorage:
 *   - reads/writes are fully synchronous (no async bootstrap waterfall
 *     before first paint — the Home list renders from disk immediately),
 *   - the backing store is memory-mapped (near-RAM speed),
 *   - every write is persisted immediately, no "flush" step to forget.
 *
 * API notes (react-native-mmkv v4, Nitro-based):
 *   - instances are created with the `createMMKV()` factory (no `new MMKV()`),
 *   - keys are removed with `instance.remove(key)` (no `.delete()`).
 * Callers elsewhere in the app go through this module rather than importing
 * the library directly, so a future library swap stays a one-file change.
 *
 * Key namespaces used across the app:
 *   'settings.v1'    → persisted Zustand settings (useSettingsStore)
 *   'files.index'    → ordered list of FileRecord ids (FileRepository)
 *   'files.record.*' → individual FileRecord payloads (FileRepository)
 */
import { createMMKV } from 'react-native-mmkv';

/**
 * Single shared instance. A dedicated id (instead of the default store)
 * means that if we ever add another store (e.g. a disposable cache), a
 * corrupt or cleared cache namespace can never take the file index with it.
 */
export const omnidocMmkv = createMMKV({
  id: 'omnidoc.main',
});
