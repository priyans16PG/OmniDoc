/**
 * SyncEngine integration test against the in-memory mocks:
 *   - pending records drain sequentially → 'success' with driveFileId,
 *   - a plain HTTP/network failure marks the record 'failed',
 *   - an AUTH_EXPIRED failure triggers a silent refresh + ONE retry (the
 *     spec's "if the token is expired, use signInSilently to refresh").
 */
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { saveRecord, listRecords } from '../src/core/files/FileRepository';
import { omnidocMmkv } from '../src/core/storage/mmkv';
import type { FileRecord } from '../src/core/files/types';
import {
  syncAllPending,
  resetStaleSyncing,
  requeueTransientFailures,
} from '../src/core/sync/SyncEngine';

// DriveClient is replaced so no network runs; DriveError must be a class so
// the engine's `instanceof` branch works.
jest.mock('../src/core/sync/DriveClient', () => {
  class DriveError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  }
  return {
    DriveError,
    uploadFileToDrive: jest.fn(),
  };
});

// The config module must report "configured" so the engine proceeds.
jest.mock('../src/config/googleAuth', () => ({
  GOOGLE_WEB_CLIENT_ID: 'test-client-id',
  GOOGLE_AUTH_SCOPES: [],
  isGoogleAuthConfigured: () => true,
}));

import { uploadFileToDrive, DriveError } from '../src/core/sync/DriveClient';

const mockUpload = uploadFileToDrive as jest.Mock;
const mockSignInSilently = GoogleSignin.signInSilently as jest.Mock;

function makeRecord(overrides: Partial<FileRecord> = {}): FileRecord {
  return {
    id: `rec-${Math.random().toString(36).slice(2, 8)}`,
    name: 'Doc.pdf',
    path: '/mock/documents/omnidoc/files/Doc.pdf',
    kind: 'pdf',
    mimeType: 'application/pdf',
    sizeBytes: 10,
    createdAt: 1,
    modifiedAt: 1,
    source: 'import',
    syncStatus: 'pending',
    ...overrides,
  };
}

beforeEach(() => {
  omnidocMmkv.clearAll();
  jest.clearAllMocks();
  mockSignInSilently.mockResolvedValue({
    type: 'success',
    data: { user: { email: 'student@gmail.com', name: 'Student' } },
  });
  mockUpload.mockResolvedValue({ ok: true, driveFileId: 'drive-id-1' });
  resetStaleSyncing();
});

test('drains pending records to success with driveFileId', async () => {
  saveRecord(makeRecord({ id: 'a' }));
  saveRecord(makeRecord({ id: 'b' }));

  await syncAllPending();

  const records = Object.fromEntries(listRecords().map(r => [r.id, r]));
  expect(records.a.syncStatus).toBe('success');
  expect(records.a.driveFileId).toBe('drive-id-1');
  expect(records.b.syncStatus).toBe('success');
  expect(mockUpload).toHaveBeenCalledTimes(2);
});

test('marks records failed on ordinary upload errors', async () => {
  saveRecord(makeRecord({ id: 'x' }));
  mockUpload.mockRejectedValue(new Error('HTTP 500'));

  await syncAllPending();

  const [record] = listRecords();
  expect(record.syncStatus).toBe('failed');
  expect(record.syncError).toContain('HTTP 500');
  // A plain failure must NOT consume the auth-retry path.
  expect(mockSignInSilently).toHaveBeenCalledTimes(1); // boot token only
});

test('retries once with a fresh token when Drive says AUTH_EXPIRED', async () => {
  saveRecord(makeRecord({ id: 'r' }));
  mockUpload
    .mockRejectedValueOnce(new DriveError('AUTH_EXPIRED', '401'))
    .mockResolvedValueOnce({ ok: true, driveFileId: 'drive-id-2' });

  await syncAllPending();

  expect(mockUpload).toHaveBeenCalledTimes(2);
  const [record] = listRecords();
  expect(record.syncStatus).toBe('success');
  expect(record.driveFileId).toBe('drive-id-2');
});

test('stale syncing records are re-queued by the self-heal', () => {
  saveRecord(makeRecord({ id: 'stuck', syncStatus: 'syncing' }));

  resetStaleSyncing();

  const [record] = listRecords();
  expect(record.syncStatus).toBe('pending');
});

test('transient network failures are re-queued; auth/HTTP failures are not', () => {
  saveRecord(makeRecord({ id: 'net', syncStatus: 'failed', syncError: 'Network error while contacting Google Drive: UnknownHostException' }));
  saveRecord(makeRecord({ id: 'auth', syncStatus: 'failed', syncError: 'Drive upload failed (HTTP 403): quota' }));

  requeueTransientFailures();

  const records = Object.fromEntries(listRecords().map(r => [r.id, r]));
  expect(records.net.syncStatus).toBe('pending');
  expect(records.auth.syncStatus).toBe('failed');
});
