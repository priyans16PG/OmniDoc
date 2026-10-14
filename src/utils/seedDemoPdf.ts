/**
 * OmniDoc — src/utils/seedDemoPdf.ts
 *
 * Demo-content generator that honors the project's "no mock data" rule:
 * instead of fake in-memory rows, it writes a REAL, valid, openable PDF to
 * the sandbox using nothing but RNFS and hand-rolled PDF 1.4 syntax.
 *
 * How the PDF is built (see `buildDemoPdf`):
 *   - five PDF objects are assembled as ASCII strings (catalog, page tree,
 *     page, font, content stream),
 *   - byte offsets are tracked while concatenating so the xref table is
 *     exact — this is what makes Adobe/Drive/WPS/Chrome accept the file,
 *   - text is ASCII-sanitized so "string length == byte length" always holds.
 *
 * The generated content doubles as in-app onboarding documentation, which
 * makes for a nice live demo: the sample document explains the app itself.
 */
import {
  importFileIntoSandbox,
  removeTempFile,
  writeTempFile,
} from '../core/files/Sandbox';
import { useDocStore } from '../store/useDocStore';
import { formatDate } from './format';

/** Escapes a line for a PDF literal string and strips non-ASCII bytes. */
function escapePdfText(value: string): string {
  return (
    value
      // ASCII-only guarantee keeps string length == byte length for /Length
      // and the xref offsets (non-ASCII chars would silently shift offsets).
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)')
  );
}

/**
 * Builds a complete, structurally valid single-page PDF as a string.
 *
 * @param bodyLines ASCII body lines, rendered at 11pt with 16pt leading.
 * @returns The full PDF document (ASCII, so `writeFile(..., 'utf8')` is
 *          byte-exact).
 */
export function buildDemoPdf(bodyLines: string[]): string {
  const content = [
    // Title block — 28pt Helvetica, near the top of a US-Letter page.
    'BT',
    '/F1 28 Tf',
    '72 780 Td',
    '(OmniDoc) Tj',
    'ET',
    // Body block — one Tj + T* (next-line) pair per line, 16pt leading.
    'BT',
    '/F1 11 Tf',
    '72 744 Td',
    '16 TL',
    ...bodyLines.flatMap(line => [`${escapePdfText(line)} Tj`, 'T*']),
    'ET',
  ].join('\n');

  // Objects are numbered 1..5 and referenced by index in the xref table.
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ' +
      '/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    // ASCII-only ⇒ JS string index == byte offset.
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });

  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n'; // the mandatory free slot 0
  offsets.forEach(offset => {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  });
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n`;
  pdf += `startxref\n${xrefOffset}\n%%EOF`;
  return pdf;
}

/**
 * Generates the sample document end-to-end:
 *   build PDF → write to `tmp/` → import through the SAME Sandbox pipeline a
 *   real OS-shared file will take in Phase 2 → clean up the temp original.
 *
 * @returns true when a record was created; false means `useDocStore`
 *          already recorded the failure in `lastError`.
 */
export async function seedDemoDocument(): Promise<boolean> {
  const stamp = formatDate(Date.now());
  const pdf = buildDemoPdf([
    `Generated ${stamp}`,
    '',
    'This sample document was generated locally on this device by OmniDoc,',
    'using nothing but react-native-fs and hand-rolled PDF syntax.',
    '',
    'What you can try right now:',
    '  1. Long-press any file to delete it from the sandbox.',
    '  2. Tap the palette button to switch light / dark / system theme.',
    '  3. Tap the sort button to toggle Recent / Name ordering.',
    '',
    'Coming in later phases:',
    '  -  OS file interception ("Open with OmniDoc")',
    '  -  Background Google Drive sync',
    '  -  Full PDF reader and on-device document scanner',
  ]);

  const tempPath = await writeTempFile(`omnidoc-demo-${Date.now()}.pdf`, pdf);
  try {
    const record = await useDocStore
      .getState()
      .importFile(tempPath, `OmniDoc Sample (${stamp}).pdf`);
    return record !== null;
  } finally {
    // The import pipeline already copied the staged file into `files/`;
    // the temp original must not linger (tmp/ is scratch space).
    await removeTempFile(tempPath).catch(() => undefined);
  }
}
