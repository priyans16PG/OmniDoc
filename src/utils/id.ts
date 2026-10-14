/**
 * OmniDoc — src/utils/id.ts
 *
 * Collision-resistant-enough ids without pulling in a uuid dependency:
 * `<base36 timestamp>-<2-char in-ms counter>-<8 random base36 chars>`.
 *
 * - sorts roughly by creation time (handy for debugging raw MMKV dumps),
 * - the counter disambiguates ids created within the same millisecond,
 * - uniqueness across reinstalls is irrelevant: ids only need to be unique
 *   within one device's store, and this scheme comfortably provides that.
 */
let inMsCounter = 0;

export function createId(): string {
  inMsCounter = (inMsCounter + 1) % 1296; // 36^2
  const timestamp = Date.now().toString(36);
  const counter = inMsCounter.toString(36).padStart(2, '0');
  const random = Math.random().toString(36).slice(2, 10);
  return `${timestamp}-${counter}-${random}`;
}
