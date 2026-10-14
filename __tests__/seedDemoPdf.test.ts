/**
 * Structural validation of the hand-rolled PDF builder.
 *
 * These assertions mirror what a real PDF viewer does on open: check the
 * header/EOF markers, verify every xref offset lands exactly on its object
 * header, and verify the stream /Length. If these pass, Adobe/Chrome/Drive
 * will render the file.
 */
import { buildDemoPdf } from '../src/utils/seedDemoPdf';

describe('buildDemoPdf', () => {
  const pdf = buildDemoPdf(['Hello OmniDoc', 'Second (parenthesised) line', 'héllo →']);

  test('has PDF 1.4 header and EOF marker', () => {
    expect(pdf.startsWith('%PDF-1.4\n')).toBe(true);
    expect(pdf.trimEnd().endsWith('%%EOF')).toBe(true);
  });

  test('xref offsets point exactly at their object headers', () => {
    const xrefStart = pdf.indexOf('xref\n');
    const lines = pdf.slice(xrefStart).split('\n');
    // lines: ['xref', '0 N', free-slot, obj offsets…, 'trailer', …]
    const count = parseInt(lines[1].split(' ')[1], 10);
    expect(count).toBe(6); // 5 objects + the mandatory free slot 0

    const offsetEntries = lines.slice(3, 3 + count - 1);
    offsetEntries.forEach((entry, index) => {
      const offset = parseInt(entry.slice(0, 10), 10);
      const marker = `${index + 1} 0 obj`;
      expect(pdf.slice(offset, offset + marker.length)).toBe(marker);
    });
  });

  test('stream /Length matches the actual stream byte count', () => {
    const match = /<< \/Length (\d+) >>\nstream\n([\s\S]*?)\nendstream/.exec(pdf);
    expect(match).not.toBeNull();
    const declared = parseInt(match![1], 10);
    expect(match![2].length).toBe(declared);
  });

  test('sanitizes non-ASCII input so offsets stay byte-exact', () => {
    expect(pdf).not.toMatch(/[^\x00-\x7F]/);
    // é folds to a plain space per the ASCII-sanitization contract.
    expect(pdf).toContain('h llo');
  });
});
