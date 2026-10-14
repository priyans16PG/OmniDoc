/**
 * Scanner pipeline tests — the spec's compression contract lives here:
 * every scanned page must pass through the compressor with 70% quality and
 * a 1200px width cap BEFORE PDF composition, and the composed PDF must be
 * imported-ready (a temp path handed back to the caller).
 */
import { NativeModules } from 'react-native';
import DocumentScanner, {
  ScanDocumentResponseStatus,
} from 'react-native-document-scanner-plugin';
import Compressor from 'react-native-compressor';
import { scanAndComposePdf } from '../src/core/scan/ScannerService';

const mockScan = DocumentScanner.scanDocument as jest.Mock;
const mockCompress = Compressor.Image.compress as jest.Mock;

let mockComposePdf: jest.Mock;

beforeAll(() => {
  // Inject the native PdfComposer before any call (the service reads it lazily).
  mockComposePdf = jest.fn(async () => 'ok');
  (NativeModules as any).PdfComposer = { composePdf: mockComposePdf };
});

beforeEach(() => {
  jest.clearAllMocks();
  mockScan.mockResolvedValue({
    status: ScanDocumentResponseStatus.Success,
    scannedImages: ['/cache/scan-1.jpg', '/cache/scan-2.jpg'],
  });
  mockCompress.mockImplementation(async path => path.replace('/cache/', '/compressed/'));
});

test('compresses every page with the spec parameters, then composes one PDF', async () => {
  const result = await scanAndComposePdf();

  expect(result.kind).toBe('success');
  if (result.kind !== 'success') return;

  expect(result.pageCount).toBe(2);
  // Spec: 70% quality, max 1200px — asserted verbatim.
  expect(mockCompress).toHaveBeenCalledTimes(2);
  expect(mockCompress).toHaveBeenCalledWith('/cache/scan-1.jpg', {
    compressionMethod: 'manual',
    quality: 70,
    maxWidth: 1200,
    returnableOutputType: 'uri',
  });
  expect(mockCompress).toHaveBeenCalledWith('/cache/scan-2.jpg', {
    compressionMethod: 'manual',
    quality: 70,
    maxWidth: 1200,
    returnableOutputType: 'uri',
  });
  // The composer receives the COMPRESSED pages, not the raw scans.
  expect(mockComposePdf).toHaveBeenCalledWith(
    ['/compressed/scan-1.jpg', '/compressed/scan-2.jpg'],
    expect.stringContaining('omnidoc/tmp'),
  );
  expect(result.tempPdfPath).toContain('.pdf');
});

test('user closing the camera reports cancelled without touching the pipeline', async () => {
  mockScan.mockResolvedValue({ status: ScanDocumentResponseStatus.Cancel });

  const result = await scanAndComposePdf();

  expect(result.kind).toBe('cancelled');
  expect(mockCompress).not.toHaveBeenCalled();
  expect(mockComposePdf).not.toHaveBeenCalled();
});

test('a native compose failure surfaces as a typed error', async () => {
  mockComposePdf.mockRejectedValueOnce(new Error('Could not read scanned page 2'));

  const result = await scanAndComposePdf();

  expect(result.kind).toBe('error');
  if (result.kind === 'error') {
    expect(result.message).toContain('page 2');
  }
});
