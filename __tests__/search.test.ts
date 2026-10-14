/**
 * Home search-bar filtering contract.
 */
import { filterFilesByQuery } from '../src/core/files/search';
import type { FileRecord } from '../src/core/files/types';

function rec(name: string): FileRecord {
  return {
    id: name,
    name,
    path: `/x/${name}`,
    kind: 'pdf',
    mimeType: 'application/pdf',
    sizeBytes: 1,
    createdAt: 1,
    modifiedAt: 1,
    source: 'import',
    syncStatus: 'local',
  };
}

const files = [rec('OmniDoc Meeting Notes.pdf'), rec('SIH2026.pdf'), rec('maths notes.pdf')];

test('an empty or whitespace query returns everything', () => {
  expect(filterFilesByQuery(files, '')).toHaveLength(3);
  expect(filterFilesByQuery(files, '   ')).toHaveLength(3);
});

test('matches case-insensitively on the name substring', () => {
  expect(filterFilesByQuery(files, 'omnidoc')).toHaveLength(1);
  expect(filterFilesByQuery(files, 'NOTES')).toHaveLength(2);
  expect(filterFilesByQuery(files, 'sih')).toHaveLength(1);
});

test('returns an empty array when nothing matches', () => {
  expect(filterFilesByQuery(files, 'invoice')).toEqual([]);
});
