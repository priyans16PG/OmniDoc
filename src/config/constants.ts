/**
 * OmniDoc — src/config/constants.ts
 *
 * Single source of truth for app-wide tuning knobs.
 * Keeping these here (instead of scattering magic values across screens and
 * services) makes the app trivial to re-brand or re-tune for a demo, and
 * documents intent right next to the value.
 */

/** Display name used across UI headers and generated documents. */
export const APP_NAME = 'OmniDoc';

/**
 * ---------------------------------------------------------------------------
 * Local sandbox layout (Phase 1)
 * ---------------------------------------------------------------------------
 * Every user file lives inside the app's private storage
 * (RNFS.DocumentDirectoryPath). Nothing is ever written outside of:
 *
 *   <DocumentDirectoryPath>/omnidoc/files   → user documents (immutable copies)
 *   <DocumentDirectoryPath>/omnidoc/tmp     → staging area for imports (Phase 2
 *                                             also stages OS-shared payloads here)
 */
export const SANDBOX_ROOT_FOLDER = 'omnidoc';
export const SANDBOX_FILES_FOLDER = 'files';
export const SANDBOX_TEMP_FOLDER = 'tmp';
/** Rendered first-page previews for the Home list (one JPEG per document). */
export const SANDBOX_THUMBS_FOLDER = 'thumbs';

/**
 * ---------------------------------------------------------------------------
 * Sync engine (Phases 2–3 — configured up front so later phases need no
 * "find and replace" across the codebase)
 * ---------------------------------------------------------------------------
 * Google Drive v3 REST endpoint used for the multipart upload. The OAuth
 * scope is deliberately the narrowest one that lets us create files we own
 * (`drive.file`) — the rest of the user's Drive stays invisible to OmniDoc.
 */
export const GOOGLE_DRIVE_UPLOAD_URL =
  'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id';
/** Plain (non-upload) Drive files endpoint — used for folder search/create. */
export const GOOGLE_DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';
export const GOOGLE_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

/** All uploaded documents are filed into this Drive folder (created on demand). */
export const GOOGLE_DRIVE_FOLDER_NAME = 'OmniDoc';
export const GOOGLE_DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';

/** Uploads beyond this size are rejected with a clear error (memory guard). */
export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

/**
 * ---------------------------------------------------------------------------
 * Scanner pipeline (Phase 4 — configured up front)
 * ---------------------------------------------------------------------------
 * Per the product spec: captured scans are compressed BEFORE being assembled
 * into a PDF — 70% JPEG quality, max 1200 px on the long edge.
 */
export const SCAN_IMAGE_QUALITY = 70;
export const SCAN_MAX_IMAGE_WIDTH = 1200;

/** Longest display name accepted on import (keeps list rows readable). */
export const MAX_FILE_NAME_LENGTH = 80;

/** List-preview width (px) for rendered PDF page thumbnails. */
export const THUMBNAIL_WIDTH = 400;
