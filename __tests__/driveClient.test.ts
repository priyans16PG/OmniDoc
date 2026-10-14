/**
 * Unit tests for DriveClient's pure helpers:
 *   - buildDriveMetadata: the JSON part that decides name/type/folder,
 *   - normalizeNativeError: native rejection codes → typed DriveError
 *     (the SyncEngine's retry logic branches on these codes).
 */
import {
  buildDriveMetadata,
  DriveError,
  normalizeNativeError,
} from '../src/core/sync/DriveClient';
import type { FileRecord } from '../src/core/files/types';

const record: FileRecord = {
  id: 'r1',
  name: 'Scanned doc.pdf',
  path: '/sandbox/Scanned doc.pdf',
  kind: 'pdf',
  mimeType: 'application/pdf',
  sizeBytes: 123,
  createdAt: 1,
  modifiedAt: 1,
  source: 'scan',
  syncStatus: 'pending',
};

describe('buildDriveMetadata', () => {
  test('names the file and pins it to the OmniDoc folder', () => {
    const json = JSON.parse(buildDriveMetadata(record, 'folder-77')) as {
      name: string;
      mimeType: string;
      parents: string[];
    };
    expect(json.name).toBe('Scanned doc.pdf');
    expect(json.mimeType).toBe('application/pdf');
    expect(json.parents).toEqual(['folder-77']);
  });
});

describe('normalizeNativeError', () => {
  test('maps the native AUTH_EXPIRED code to a typed error', () => {
    const native = Object.assign(new Error('Drive rejected the token (HTTP 401)'), {
      code: 'AUTH_EXPIRED',
    });
    const mapped = normalizeNativeError(native);
    expect(mapped).toBeInstanceOf(DriveError);
    expect(mapped.code).toBe('AUTH_EXPIRED');
  });

  test('maps NETWORK_FAILED and defaults everything else to HTTP_ERROR', () => {
    expect(normalizeNativeError(Object.assign(new Error('timeout'), { code: 'NETWORK_FAILED' })).code).toBe('NETWORK_FAILED');
    expect(normalizeNativeError(new Error('boom')).code).toBe('HTTP_ERROR');
    expect(normalizeNativeError('weird').code).toBe('HTTP_ERROR');
  });
});
