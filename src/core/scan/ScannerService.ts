/**
 * OmniDoc — src/core/scan/ScannerService.ts
 *
 * The Phase 4 "Create New" pipeline, exactly per the product spec:
 *
 *   1. SCAN    — react-native-document-scanner-plugin opens the native
 *                camera scanner (auto edge-detect + crop) → page image paths.
 *   2. COMPRESS— every page goes through react-native-compressor BEFORE PDF
 *                assembly: 70% quality, max 1200px width (constants.ts).
 *   3. COMPOSE — PdfComposerModule (native Android PdfDocument) merges the
 *                compressed pages into ONE multi-page PDF in `tmp/`.
 *
 * The resulting temp PDF is returned to the caller, which imports it through
 * the regular Sandbox pipeline (→ record source:'scan', syncStatus:'pending')
 * and deletes the temp file afterwards.
 */
import { NativeModules } from 'react-native';
import DocumentScanner, {
  ResponseType,
  ScanDocumentResponseStatus,
} from 'react-native-document-scanner-plugin';
import Compressor from 'react-native-compressor';
import {
  SCAN_IMAGE_QUALITY,
  SCAN_MAX_IMAGE_WIDTH,
} from '../../config/constants';
import { getTempFilePath } from '../files/Sandbox';

interface PdfComposerNativeModule {
  composePdf(imagePaths: string[], outputPath: string): Promise<'ok'>;
}

export type ScanComposeResult =
  | { kind: 'success'; tempPdfPath: string; pageCount: number }
  | { kind: 'cancelled' }
  | { kind: 'error'; message: string };

/**
 * Runs the full scan → compress → compose pipeline.
 * Camera permission is requested by the scanner plugin itself.
 */
export async function scanAndComposePdf(): Promise<ScanComposeResult> {
  // Read lazily (not at module scope) so Jest can inject a mock. No platform
  // gate here — the undefined check IS the platform check (iOS/Jest: absent).
  const pdfComposerNative = NativeModules.PdfComposer as
    | PdfComposerNativeModule
    | undefined;

  // 1. Scan (native camera UI).
  let scanResponse;
  try {
    scanResponse = await DocumentScanner.scanDocument({
      responseType: ResponseType.ImageFilePath,
    });
  } catch (err) {
    return {
      kind: 'error',
      message: err instanceof Error ? err.message : 'The scanner could not be opened',
    };
  }
  if (scanResponse.status !== ScanDocumentResponseStatus.Success) {
    return { kind: 'cancelled' };
  }
  const scannedImages = scanResponse.scannedImages ?? [];
  if (scannedImages.length === 0) {
    return { kind: 'cancelled' };
  }

  // 2. Compress EVERY page before PDF assembly (spec requirement).
  const compressedPages: string[] = [];
  try {
    for (const image of scannedImages) {
      const compressed = await Compressor.Image.compress(image, {
        compressionMethod: 'manual',
        quality: SCAN_IMAGE_QUALITY,
        maxWidth: SCAN_MAX_IMAGE_WIDTH,
        returnableOutputType: 'uri',
      });
      compressedPages.push(compressed);
    }
  } catch (err) {
    return {
      kind: 'error',
      message: err instanceof Error ? err.message : 'Could not process the scanned pages',
    };
  }

  // 3. Compose the multi-page PDF (native module).
  if (pdfComposerNative === undefined) {
    return { kind: 'error', message: 'PDF composer is not available on this platform' };
  }
  const outputPath = getTempFilePath(`scan-${Date.now()}.pdf`);
  try {
    await pdfComposerNative.composePdf(compressedPages, outputPath);
  } catch (err) {
    return {
      kind: 'error',
      message: err instanceof Error ? err.message : 'Could not build the PDF',
    };
  }

  return { kind: 'success', tempPdfPath: outputPath, pageCount: compressedPages.length };
}
