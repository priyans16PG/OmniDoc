/**
 * Jest manual mock for `@dr.pogodin/react-native-fs` (node_modules mock —
 * picked up automatically by Jest).
 *
 * Simulates the small FS surface OmniDoc uses with an in-memory Map:
 * path → string contents. Copy/move/unlink/stat semantics (including
 * ENOENT errors) mirror the real library so Sandbox error paths are
 * actually exercised in tests.
 */

const crypto = require('crypto');

const files = new Map();

function enoent(path) {
  const error = new Error(`ENOENT: no such file or directory, open '${path}'`);
  error.code = 'ENOENT';
  return error;
}

module.exports = {
  DocumentDirectoryPath: '/mock/documents',

  exists: jest.fn(async path => files.has(path)),

  mkdir: jest.fn(async () => undefined),

  /** Real MD5 of the mocked contents — drives content-hash dedup tests. */
  hash: jest.fn(async (path, algorithm) => {
    if (!files.has(path)) {
      throw enoent(path);
    }
    return crypto
      .createHash(algorithm || 'md5')
      .update(files.get(path), 'utf8')
      .digest('hex');
  }),

  writeFile: jest.fn(async (path, contents) => {
    files.set(path, String(contents));
  }),

  readFile: jest.fn(async (path, encoding) => {
    if (!files.has(path)) {
      throw enoent(path);
    }
    const contents = files.get(path);
    // Buffers simulate real binary files (xlsx/docx tests): base64 callers
    // get the binary encoded, utf8 callers get the decoded text.
    if (Buffer.isBuffer(contents)) {
      return encoding === 'base64' ? contents.toString('base64') : contents.toString('utf8');
    }
    if (encoding === 'base64') {
      return Buffer.from(contents, 'utf8').toString('base64');
    }
    return contents;
  }),

  copyFile: jest.fn(async (from, to) => {
    if (!files.has(from)) {
      throw enoent(from);
    }
    files.set(to, files.get(from));
  }),

  moveFile: jest.fn(async (from, to) => {
    if (!files.has(from)) {
      throw enoent(from);
    }
    files.set(to, files.get(from));
    files.delete(from);
  }),

  unlink: jest.fn(async path => {
    if (!files.delete(path)) {
      throw enoent(path);
    }
  }),

  stat: jest.fn(async path => {
    if (!files.has(path)) {
      throw enoent(path);
    }
    return {
      size: files.get(path).length,
      mtime: new Date(),
      ctime: new Date(),
    };
  }),

  /** Test helpers: direct access to the fake file table. */
  __mockFiles: files,
  __clearMockFiles: () => files.clear(),
};
