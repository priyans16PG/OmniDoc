/**
 * OmniDoc — src/core/sync/DriveClient.ts
 *
 * Google Drive v3 REST client (no SDK — per the project's architecture).
 *
 * Upload path: the multipart/related body is assembled NATIVELY (see
 * DriveUploadModule.kt) because React Native's Blob refuses ArrayBuffer
 * parts and JS "binary strings" get mangled to UTF-8 by the network layer.
 * The native module streams the sandbox file straight into the request —
 * constant memory, correct bytes, any file size.
 *
 * What stays in JS: authentication header plumbing, Drive folder
 * management (pure JSON calls — safe for fetch), and error normalization.
 */
import { NativeModules, Platform } from 'react-native';
import {
  GOOGLE_DRIVE_FILES_URL,
  GOOGLE_DRIVE_FOLDER_MIME,
  GOOGLE_DRIVE_FOLDER_NAME,
  GOOGLE_DRIVE_UPLOAD_URL,
  MAX_UPLOAD_BYTES,
} from '../../config/constants';
import { omnidocMmkv } from '../storage/mmkv';
import type { FileRecord } from '../files/types';

/** Typed upload failure codes (mirrors SandboxError style). */
export type DriveErrorCode =
  | 'AUTH_EXPIRED'
  | 'FILE_TOO_LARGE'
  | 'MODULE_MISSING'
  | 'READ_FAILED'
  | 'FOLDER_FAILED'
  | 'HTTP_ERROR'
  | 'NETWORK_FAILED';

export class DriveError extends Error {
  readonly code: DriveErrorCode;

  constructor(code: DriveErrorCode, message: string) {
    super(message);
    this.name = 'DriveError';
    this.code = code;
  }
}

interface DriveUploadNativeModule {
  uploadMultipart(
    filePath: string,
    metadataJson: string,
    mimeType: string,
    accessToken: string,
    uploadUrl: string,
  ): Promise<string>;
}

/** Undefined on platforms without the native module (iOS, Jest). */
const driveUploadNative =
  Platform.OS === 'android'
    ? (NativeModules.DriveUpload as DriveUploadNativeModule | undefined)
    : undefined;

/** MMKV cache key for the "OmniDoc" Drive folder id (created on demand). */
const DRIVE_FOLDER_KEY = 'sync.driveFolderId';

/**
 * Builds the JSON metadata part of the upload. Pure + exported for tests:
 * it decides the file's name, type and destination folder on Drive.
 */
export function buildDriveMetadata(record: FileRecord, folderId: string): string {
  return JSON.stringify({
    name: record.name,
    mimeType: record.mimeType,
    parents: [folderId],
  });
}

/**
 * Maps a native-module rejection into a typed DriveError. Pure + exported
 * for tests — the SyncEngine branches on `code` (AUTH_EXPIRED → refresh).
 */
export function normalizeNativeError(err: unknown): DriveError {
  const code = (err as { code?: string } | null)?.code;
  const message = err instanceof Error ? err.message : String(err);
  switch (code) {
    case 'AUTH_EXPIRED':
      return new DriveError('AUTH_EXPIRED', message || 'Drive rejected the token');
    case 'READ_FAILED':
      return new DriveError('READ_FAILED', message || 'Could not read the sandbox file');
    case 'NETWORK_FAILED':
      // Message carries the underlying exception (DNS/SSL/timeout…).
      return new DriveError('NETWORK_FAILED', message || 'Network error while contacting Google Drive');
    default:
      return new DriveError('HTTP_ERROR', message || 'Drive upload failed');
  }
}

/**
 * Finds (or creates) the "OmniDoc" folder in the user's Drive and caches its
 * id in MMKV. With the `drive.file` scope the search only ever sees files
 * this app created, so a stale id degrades to "create a new one".
 * JSON-only calls — plain fetch is safe here.
 */
export async function ensureDriveFolder(accessToken: string): Promise<string> {
  const cachedId = omnidocMmkv.getString(DRIVE_FOLDER_KEY);
  if (cachedId !== undefined) {
    return cachedId;
  }

  const query =
    `name='${GOOGLE_DRIVE_FOLDER_NAME}' and ` +
    `mimeType='${GOOGLE_DRIVE_FOLDER_MIME}' and trashed=false`;
  let searchResponse: Response;
  try {
    searchResponse = await fetch(
      `${GOOGLE_DRIVE_FILES_URL}?q=${encodeURIComponent(query)}&fields=files(id)`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
  } catch {
    throw new DriveError('NETWORK_FAILED', 'Network error while searching Drive folders');
  }

  if (searchResponse.status === 401 || searchResponse.status === 403) {
    // Include Google's own reason — e.g. "Drive API has not been used in
    // project … or is disabled" vs "Invalid Credentials" — these need
    // completely different fixes (enable API vs re-consent scopes).
    const reason = await extractGoogleReason(searchResponse);
    throw new DriveError('AUTH_EXPIRED', `Drive folder search rejected (HTTP ${searchResponse.status}): ${reason}`);
  }

  if (searchResponse.ok) {
    const payload = (await searchResponse.json()) as { files?: { id: string }[] };
    const existing = payload.files?.[0]?.id;
    if (existing !== undefined) {
      omnidocMmkv.set(DRIVE_FOLDER_KEY, existing);
      return existing;
    }
  }

  // Not found (or a transient search error that is safe to treat as
  // not-found) → create the folder.
  let createResponse: Response;
  try {
    createResponse = await fetch(GOOGLE_DRIVE_FILES_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: GOOGLE_DRIVE_FOLDER_NAME,
        mimeType: GOOGLE_DRIVE_FOLDER_MIME,
      }),
    });
  } catch {
    throw new DriveError('NETWORK_FAILED', 'Network error while creating the Drive folder');
  }
  if (createResponse.status === 401 || createResponse.status === 403) {
    const reason = await extractGoogleReason(createResponse);
    throw new DriveError('AUTH_EXPIRED', `Drive folder creation rejected (HTTP ${createResponse.status}): ${reason}`);
  }
  if (!createResponse.ok) {
    throw new DriveError(
      'FOLDER_FAILED',
      `Could not create the Drive folder (HTTP ${createResponse.status})`,
    );
  }
  const created = (await createResponse.json()) as { id: string };
  omnidocMmkv.set(DRIVE_FOLDER_KEY, created.id);
  return created.id;
}

export interface DriveUploadSuccess {
  ok: true;
  driveFileId: string;
}

/**
 * Reads Google's error explanation out of a Drive JSON error response so
 * syncError can say WHY (disabled API vs bad token vs quota). Truncated to
 * stay readable in the UI.
 */
async function extractGoogleReason(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: { message?: string } };
    return (body.error?.message ?? 'no details').slice(0, 200);
  } catch {
    return 'no details available';
  }
}

/**
 * Uploads one sandbox file to Drive. Throws DriveError — the SyncEngine is
 * the caller and decides how failures map onto syncStatus.
 */
export async function uploadFileToDrive(
  accessToken: string,
  record: FileRecord,
): Promise<DriveUploadSuccess> {
  if (driveUploadNative === undefined) {
    throw new DriveError('MODULE_MISSING', 'Native upload module is unavailable');
  }
  if (record.sizeBytes > MAX_UPLOAD_BYTES) {
    throw new DriveError(
      'FILE_TOO_LARGE',
      `${record.name} is larger than the ${Math.round(MAX_UPLOAD_BYTES / (1024 * 1024))} MB upload limit`,
    );
  }

  const folderId = await ensureDriveFolder(accessToken);
  const metadataJson = buildDriveMetadata(record, folderId);

  try {
    // Native streaming upload — see DriveUploadModule.kt for the wire format.
    const driveFileId = await driveUploadNative.uploadMultipart(
      record.path,
      metadataJson,
      record.mimeType,
      accessToken,
      GOOGLE_DRIVE_UPLOAD_URL,
    );
    return { ok: true, driveFileId };
  } catch (err) {
    throw normalizeNativeError(err);
  }
}
