/**
 * OmniDoc — src/utils/base64.ts
 *
 * Base64 → bytes, decoded chunk-wise (one giant atob call spikes memory on
 * multi-MB files; chunks keep the peak reasonable). ASCII-safe: base64 is
 * ASCII by definition, so string length == byte length at every step.
 */
const CHUNK = 0x8000; // 32k chars per atob call

/** Ambient declaration — Hermes provides atob globally (RN 0.74+). */
declare const atob: (data: string) => string;

export function base64ToUint8Array(base64: string): Uint8Array {
  const byteChunks: Uint8Array[] = [];
  let totalLength = 0;

  for (let i = 0; i < base64.length; i += CHUNK) {
    const slice = base64.slice(i, i + CHUNK);
    const binary = atob(slice);
    const bytes = new Uint8Array(binary.length);
    for (let j = 0; j < binary.length; j += 1) {
      bytes[j] = binary.charCodeAt(j);
    }
    byteChunks.push(bytes);
    totalLength += bytes.length;
  }

  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of byteChunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  return base64ToUint8Array(base64).buffer as ArrayBuffer;
}
