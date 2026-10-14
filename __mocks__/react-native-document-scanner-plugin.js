/**
 * Jest manual mock for `react-native-document-scanner-plugin` (automatic).
 * `scanDocument` is a jest.fn — tests set the response per scenario.
 */

const ResponseType = { Base64: 'base64', ImageFilePath: 'imageFilePath' };
const ScanDocumentResponseStatus = { Success: 'success', Cancel: 'cancel' };

module.exports = {
  __esModule: true,
  default: {
    scanDocument: jest.fn(),
  },
  ResponseType,
  ScanDocumentResponseStatus,
};
