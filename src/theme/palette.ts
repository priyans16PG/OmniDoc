/**
 * OmniDoc — src/theme/palette.ts
 *
 * Hand-rolled two-palette theme (no styling library on purpose — the app is
 * small, and a plain object keeps every color greppable). Components never
 * read colors directly; they receive a `Palette` prop, which makes row
 * re-renders on theme change explicit and cheap.
 */
import type { ThemePreference } from '../store/useSettingsStore';

export interface Palette {
  isDark: boolean;
  background: string;
  surface: string;
  border: string;
  text: string;
  textSecondary: string;
  accent: string;
  /** Readable text/icon color on top of `accent`. */
  onAccent: string;
  danger: string;
  /** Soft banner background behind `danger` text. */
  dangerSoft: string;
}

export const lightPalette: Palette = {
  isDark: false,
  background: '#F4F5F7',
  surface: '#FFFFFF',
  border: '#E3E5E8',
  text: '#111827',
  textSecondary: '#6B7280',
  accent: '#4F46E5',
  onAccent: '#FFFFFF',
  danger: '#DC2626',
  dangerSoft: '#FEE2E2',
};

export const darkPalette: Palette = {
  isDark: true,
  background: '#0B0F19',
  surface: '#151B28',
  border: '#232B3B',
  text: '#F3F4F6',
  textSecondary: '#9CA3AF',
  accent: '#818CF8',
  onAccent: '#0B0F19',
  danger: '#F87171',
  dangerSoft: '#3B1A1A',
};

/** Resolves the user preference against the OS color scheme. */
export function paletteFor(
  preference: ThemePreference,
  systemScheme: 'light' | 'dark' | null | undefined,
): Palette {
  const isDark =
    preference === 'dark' || (preference === 'system' && systemScheme === 'dark');
  return isDark ? darkPalette : lightPalette;
}
