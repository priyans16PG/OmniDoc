/**
 * OmniDoc — src/store/useSettingsStore.ts
 *
 * User preferences, persisted through Zustand's official `persist`
 * middleware backed by MMKV (synchronous under the hood, so settings are
 * available during the very first render — no hydration flicker).
 */
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import { omnidocMmkv } from '../core/storage/mmkv';

export type ThemePreference = 'light' | 'dark' | 'system';
export type SortOrder = 'recent' | 'name';

/**
 * MMKV ↔ zustand-persist adapter. The persist API is async-shaped (it also
 * supports AsyncStorage), but MMKV answers synchronously — everything stays
 * on the JS thread with zero latency.
 */
const mmkvStorage: StateStorage = {
  getItem: name => omnidocMmkv.getString(name) ?? null,
  setItem: (name, value) => omnidocMmkv.set(name, value),
  removeItem: name => omnidocMmkv.remove(name),
};

interface SettingsState {
  themePreference: ThemePreference;
  sortOrder: SortOrder;
  /** Guards the one-time demo-document seeding on first launch. */
  hasSeededDemoDoc: boolean;

  setThemePreference: (preference: ThemePreference) => void;
  /** light → dark → system → light … (single-tap header button). */
  cycleThemePreference: () => void;
  /** recent → name → recent … (single-tap header button). */
  cycleSortOrder: () => void;
  markDemoDocSeeded: () => void;
}

const THEME_CYCLE: ThemePreference[] = ['light', 'dark', 'system'];
const SORT_CYCLE: SortOrder[] = ['recent', 'name'];

function nextInCycle<T>(cycle: T[], current: T): T {
  return cycle[(cycle.indexOf(current) + 1) % cycle.length];
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    set => ({
      themePreference: 'system',
      sortOrder: 'recent',
      hasSeededDemoDoc: false,

      setThemePreference: preference => {
        set({ themePreference: preference });
      },
      cycleThemePreference: () => {
        set(state => ({ themePreference: nextInCycle(THEME_CYCLE, state.themePreference) }));
      },
      cycleSortOrder: () => {
        set(state => ({ sortOrder: nextInCycle(SORT_CYCLE, state.sortOrder) }));
      },
      markDemoDocSeeded: () => {
        set({ hasSeededDemoDoc: true });
      },
    }),
    {
      // Versioned key: bump to 'settings.v2' when the shape ever changes and
      // add a `migrate` function, instead of silently dropping user prefs.
      name: 'settings.v1',
      storage: createJSONStorage(() => mmkvStorage),
    },
  ),
);
