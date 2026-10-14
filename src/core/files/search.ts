/**
 * OmniDoc — src/core/files/search.ts
 *
 * List filtering for the Home search bar. Pure + exported for tests.
 */
import type { FileRecord } from './types';

/**
 * Filters records by a case-insensitive name substring.
 * An empty/whitespace query returns the list unchanged.
 */
export function filterFilesByQuery(
  files: FileRecord[],
  query: string,
): FileRecord[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') {
    return files;
  }
  return files.filter(file => file.name.toLowerCase().includes(needle));
}
