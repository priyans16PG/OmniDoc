/**
 * OmniDoc — src/core/files/Sandbox.ts
 *
 * The ONLY module allowed to touch the file system on behalf of user
 * documents. Everything the rest of the app ever learns about a file (its
 * final path, its size) comes from here, and every destructive operation is
 * guarded so OmniDoc can never read-modify-delete anything outside its own
 * private storage.
 *
 * Design rules enforced in this file:
 *
 *  1. Copies, never references — imported files are copied into the sandbox
 *     so the original (often an OS cache entry that the system may evict at
 *     any time) disappearing later cannot break the app.
 *
 *  2. Stage-then-commit — a copy lands in `tmp/` first and is *moved* into
 *     `files/`. A crash mid-copy can therefore never leave a truncated file
 *     in the user-facing folder.
 *
 *  3. Containment — every path that reaches a write/delete operation is
 *     checked against the sandbox root (see `assertInsideSandbox`).
 *
 *  4. Typed failures — every error is rethrown as a `SandboxError` with a
 *     machine-readable code, so callers can branch on the code instead of
 *     parsing error strings.
 */
import {
  DocumentDirectoryPath,
  copyFile,
  exists,
  hash,
  mkdir,
  moveFile,
  stat,
  unlink,
  writeFile,
} from '@dr.pogodin/react-native-fs';
import {
  MAX_FILE_NAME_LENGTH,
  SANDBOX_FILES_FOLDER,
  SANDBOX_ROOT_FOLDER,
  SANDBOX_TEMP_FOLDER,
  SANDBOX_THUMBS_FOLDER,
} from '../../config/constants';

/** Machine-readable failure codes surfaced by every Sandbox function. */
export type SandboxErrorCode =
  | 'MKDIR_FAILED'
  | 'WRITE_FAILED'
  | 'SOURCE_NOT_FOUND'
  | 'COPY_FAILED'
  | 'MOVE_FAILED'
  | 'STAT_FAILED'
  | 'DELETE_FAILED'
  | 'OUTSIDE_SANDBOX'
  | 'PATH_TAKEN';

/**
 * Typed error thrown by every Sandbox operation. `cause` carries the
 * original library error for logging/debugging without losing the stack.
 */
export class SandboxError extends Error {
  readonly code: SandboxErrorCode;
  readonly cause?: unknown;

  constructor(code: SandboxErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = 'SandboxError';
    this.code = code;
    this.cause = cause;
  }
}

/** POSIX-ish join that also collapses accidental double slashes. */
function join(...parts: string[]): string {
  return parts.join('/').replace(/\/{2,}/g, '/');
}

/** Absolute sandbox root: <DocumentDirectoryPath>/omnidoc */
export function getSandboxRoot(): string {
  return join(DocumentDirectoryPath, SANDBOX_ROOT_FOLDER);
}

/** Folder holding the committed, user-facing documents. */
export function getFilesDir(): string {
  return join(getSandboxRoot(), SANDBOX_FILES_FOLDER);
}

/** Folder holding in-flight copies (staging) and scratch files. */
export function getTempDir(): string {
  return join(getSandboxRoot(), SANDBOX_TEMP_FOLDER);
}

/** Folder holding rendered list previews (one JPEG per document). */
export function getThumbsDir(): string {
  return join(getSandboxRoot(), SANDBOX_THUMBS_FOLDER);
}

/**
 * A scratch path inside `tmp/` WITHOUT writing anything — for native
 * producers (PdfComposerModule) that create the file themselves. The path
 * is containment-valid for removeTempFile afterwards.
 */
export function getTempFilePath(fileName: string): string {
  return join(getTempDir(), sanitizeFileName(fileName));
}

/** Preview path inside the thumbs folder for a document id. */
export function getThumbFilePath(fileName: string): string {
  return join(getThumbsDir(), sanitizeFileName(fileName));
}

/** Removes a rendered preview (containment-checked, idempotent). */
export async function deleteThumbnail(thumbPath: string): Promise<void> {
  assertInsideSandbox(thumbPath);
  await unlinkIfExists(thumbPath);
}

/**
 * Creates the sandbox folder tree. Idempotent and cheap — call it on every
 * cold start (App.tsx does) and before any import.
 */
export async function ensureSandboxDirectories(): Promise<void> {
  for (const dir of [getSandboxRoot(), getFilesDir(), getTempDir(), getThumbsDir()]) {
    try {
      if (!(await exists(dir))) {
        await mkdir(dir);
      }
    } catch (err) {
      throw new SandboxError('MKDIR_FAILED', `Could not create sandbox folder: ${dir}`, err);
    }
  }
}

/**
 * Makes an arbitrary, user- or OS-supplied filename safe for our sandbox:
 * strips path separators and control characters, normalizes unicode, keeps
 * the extension, and caps the length so list rows stay readable.
 */
export function sanitizeFileName(rawName: string): string {
  // NFKD + combining-mark removal folds accented characters to plain ASCII
  // (e.g. "résumé.pdf" → "resume.pdf") so the name survives every viewer.
  const normalized = rawName.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');

  let name = normalized
    .replace(/[\\/:*?"<>|\u0000-\u001F]/g, '_') // OS-illegal + control chars
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, ''); // no leading dots (hidden files)

  if (name === '') {
    name = 'untitled';
  }

  // Cap total length but never chop off the extension.
  const dot = name.lastIndexOf('.');
  const ext = dot > 0 ? name.slice(dot) : '';
  const stem = dot > 0 ? name.slice(0, dot) : name;
  if (stem.length + ext.length > MAX_FILE_NAME_LENGTH) {
    name = stem.slice(0, MAX_FILE_NAME_LENGTH - ext.length) + ext;
  }
  return name;
}

/**
 * Hard containment gate. Throws OUTSIDE_SANDBOX unless `targetPath` points
 * strictly inside the sandbox root (and contains no `..` traversal). Every
 * mutating operation in this module calls this first.
 */
export function assertInsideSandbox(targetPath: string): void {
  const rootWithSlash = getSandboxRoot().replace(/\\/g, '/') + '/';
  const normalized = targetPath.replace(/\\/g, '/');
  if (!normalized.startsWith(rootWithSlash) || normalized.includes('/../')) {
    throw new SandboxError(
      'OUTSIDE_SANDBOX',
      `Refusing to touch a path outside the OmniDoc sandbox: ${targetPath}`,
    );
  }
}

/** stat() that degrades to `null` instead of throwing ("gone or unreadable"). */
async function safeStat(path: string): Promise<{ sizeBytes: number } | null> {
  try {
    const result = await stat(path);
    return { sizeBytes: Number(result.size) || 0 };
  } catch {
    return null;
  }
}

/**
 * Size of a file that is ABOUT to be imported (before any copying) — the
 * dedup key half in useDocStore ("same name + same size = same file").
 * Null when the source is gone/unreadable; callers then just proceed and
 * surface the regular import error.
 */
export async function peekSourceSize(sourcePath: string): Promise<number | null> {
  const statResult = await safeStat(sourcePath);
  return statResult === null ? null : statResult.sizeBytes;
}

/**
 * MD5 of a file that is ABOUT to be imported — the strong half of the dedup
 * identity ("same bytes = same file", even under a different name). Null
 * when hashing fails; callers then fall back to the name+size check.
 */
export async function hashSourceFile(sourcePath: string): Promise<string | null> {
  try {
    return await hash(sourcePath, 'md5');
  } catch (err) {
    console.warn(`[Sandbox] hash failed for ${sourcePath}`, err);
    return null;
  }
}

/** unlink() that treats "already gone" as success (idempotent deletes). */
async function unlinkIfExists(path: string): Promise<void> {
  try {
    if (await exists(path)) {
      await unlink(path);
    }
  } catch (err) {
    // Best-effort cleanup — the caller's original error matters more.
    console.warn(`[Sandbox] Cleanup unlink failed for ${path}`, err);
  }
}

/** Result payload of a successful import. */
export interface ImportedFile {
  /** Sanitized display name (may differ from the suggested name). */
  name: string;
  /** Final committed path inside the sandbox `files/` folder. */
  path: string;
  /** Byte size verified against the source after the copy. */
  sizeBytes: number;
}

/**
 * Copies a file from anywhere on disk into the sandbox.
 *
 * Pipeline: stat source → copy into `tmp/` → move into `files/` under a
 * unique, collision-free name → verify byte size. This is the SAME pipeline
 * OS-intercepted files will take in Phase 2 and scanner output in Phase 4.
 *
 * @param sourcePath    Absolute path of the file to import (may vanish — OS caches).
 * @param suggestedName Preferred display name; sanitized before use.
 */
export async function importFileIntoSandbox(
  sourcePath: string,
  suggestedName: string,
): Promise<ImportedFile> {
  // 1. The source must exist. OS cache entries can disappear between the
  //    intent arriving and us handling it — fail loudly, never silently.
  const sourceStat = await safeStat(sourcePath);
  if (sourceStat === null) {
    throw new SandboxError(
      'SOURCE_NOT_FOUND',
      `Import source does not exist (or is unreadable): ${sourcePath}`,
    );
  }

  // 2. Copy into the staging folder so the final location only ever sees a
  //    complete file, even if the process dies mid-copy.
  const safeName = sanitizeFileName(suggestedName);
  const dot = safeName.lastIndexOf('.');
  const ext = dot > 0 ? safeName.slice(dot) : '';
  const stagePath = join(
    getTempDir(),
    `stage-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}${ext}`,
  );
  try {
    await copyFile(sourcePath, stagePath);
  } catch (err) {
    throw new SandboxError('COPY_FAILED', `Could not copy "${sourcePath}" into staging`, err);
  }

  // 3. Commit: move the staged copy to a unique user-facing path.
  const destination = await findUniqueDestination(safeName);
  try {
    await moveFile(stagePath, destination);
  } catch (err) {
    await unlinkIfExists(stagePath);
    throw new SandboxError('MOVE_FAILED', `Could not commit import to ${destination}`, err);
  }

  // 4. Verify the committed copy against the source (byte-count parity).
  const destinationStat = await safeStat(destination);
  if (destinationStat === null) {
    throw new SandboxError('STAT_FAILED', `Imported file could not be verified at ${destination}`);
  }
  if (sourceStat.sizeBytes > 0 && destinationStat.sizeBytes !== sourceStat.sizeBytes) {
    await unlinkIfExists(destination);
    throw new SandboxError(
      'COPY_FAILED',
      `Size mismatch after import (${sourceStat.sizeBytes} → ${destinationStat.sizeBytes} bytes)`,
    );
  }

  return {
    // The COMMITTED name — if findUniqueDestination appended " (2)", the
    // record must show that, or two rows can end up with identical names
    // while the disk files differ.
    name: destination.slice(destination.lastIndexOf('/') + 1),
    path: destination,
    sizeBytes: destinationStat.sizeBytes,
  };
}

/**
 * Deletes a file inside the sandbox. Deleting a path that is already gone is
 * a success (idempotent) — mirrors how the record store behaves.
 */
export async function deleteSandboxFile(targetPath: string): Promise<void> {
  // Hard gate: no delete may ever escape the sandbox.
  assertInsideSandbox(targetPath);
  try {
    if (await exists(targetPath)) {
      await unlink(targetPath);
    }
  } catch (err) {
    throw new SandboxError('DELETE_FAILED', `Could not delete ${targetPath}`, err);
  }
}

/**
 * Writes scratch content (e.g. the generated demo PDF) into `tmp/` and
 * returns its path. Contents must be plain ASCII/UTF-8 text; binary writers
 * should go through base64 → writeFile in their own module.
 */
export async function writeTempFile(fileName: string, contents: string): Promise<string> {
  const path = join(getTempDir(), sanitizeFileName(fileName));
  try {
    await writeFile(path, contents, 'utf8');
    return path;
  } catch (err) {
    throw new SandboxError('WRITE_FAILED', `Could not write temp file ${path}`, err);
  }
}

/** Removes a scratch file from `tmp/` (containment-checked, idempotent). */
export async function removeTempFile(tempPath: string): Promise<void> {
  assertInsideSandbox(tempPath);
  await unlinkIfExists(tempPath);
}

/**
 * Returns `files/<name>` with a numeric " (n)" suffix when the name is
 * taken — never overwrites an existing document, capped to avoid runaway
 * loops on pathological inputs.
 */
async function findUniqueDestination(sanitizedName: string): Promise<string> {
  const dot = sanitizedName.lastIndexOf('.');
  const stem = dot > 0 ? sanitizedName.slice(0, dot) : sanitizedName;
  const ext = dot > 0 ? sanitizedName.slice(dot) : '';

  let candidate = join(getFilesDir(), sanitizedName);
  let counter = 2;
  while (await exists(candidate)) {
    if (counter > 999) {
      throw new SandboxError('PATH_TAKEN', `Could not find a free name for "${sanitizedName}"`);
    }
    candidate = join(getFilesDir(), `${stem} (${counter})${ext}`);
    counter += 1;
  }
  return candidate;
}
