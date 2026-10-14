/**
 * OmniDoc — src/utils/format.ts
 *
 * Pure formatting helpers (no React, no native modules) — trivially unit
 * testable and safe to import from anywhere.
 */

/** Human-readable byte sizes: "0 B", "42 B", "1.4 KB", "3.2 MB", "1.1 GB". */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exponent = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1,
  );
  const value = bytes / 1024 ** exponent;
  const rounded =
    exponent === 0 ? String(Math.round(value)) : value.toFixed(value >= 100 ? 0 : 1);
  return `${rounded} ${units[exponent]}`;
}

const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const pad2 = (value: number) => (value < 10 ? `0${value}` : String(value));

/**
 * Deterministic "05 Oct 2026, 14:32" formatting.
 * Deliberately avoids Intl.DateTimeFormat: Hermes ships without full ICU
 * data on some Android builds (device-dependent), and the design calls for
 * one fixed style anyway.
 */
export function formatDate(epochMs: number): string {
  const date = new Date(epochMs);
  return (
    `${pad2(date.getDate())} ${MONTHS[date.getMonth()]} ${date.getFullYear()}` +
    `, ${pad2(date.getHours())}:${pad2(date.getMinutes())}`
  );
}

/**
 * "Today, 14:32" / "Yesterday, 09:04" for recent items, full date otherwise.
 * `now` is injectable so tests can freeze time.
 */
export function formatRelative(epochMs: number, now: number = Date.now()): string {
  const startOfDay = (ms: number) => {
    const date = new Date(ms);
    date.setHours(0, 0, 0, 0);
    return date.getTime();
  };
  const dayDifference = Math.round(
    (startOfDay(now) - startOfDay(epochMs)) / 86_400_000,
  );

  if (dayDifference <= 0) {
    const time = new Date(epochMs);
    return `Today, ${pad2(time.getHours())}:${pad2(time.getMinutes())}`;
  }
  if (dayDifference === 1) {
    const time = new Date(epochMs);
    return `Yesterday, ${pad2(time.getHours())}:${pad2(time.getMinutes())}`;
  }
  return formatDate(epochMs);
}
