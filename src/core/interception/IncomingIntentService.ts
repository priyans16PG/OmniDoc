/**
 * OmniDoc — src/core/interception/IncomingIntentService.ts
 *
 * Single subscription point for "the OS handed us a document" events.
 * Covers both entry moments of the Default-App workflow:
 *
 *   - cold start  → the Activity's launching intent (getInitialFile),
 *   - warm start  → onNewIntent on a singleTask activity (DeviceEvent).
 *
 * Consumers get a normalized `IncomingFile` whose `sourcePath` ALWAYS points
 * at a real file (native module resolves content:// into a cache copy), so
 * the regular Sandbox import pipeline just works. `temporary` tells the
 * consumer to clean up our cache copy after a successful import.
 */
import { DeviceEventEmitter } from 'react-native';
import {
  INCOMING_INTENT_EVENT,
  incomingIntentNative,
  type IncomingIntentPayload,
} from './nativeBridge';

export interface IncomingFile {
  /** Real, readable file path (cache copy for content:// payloads). */
  sourcePath: string;
  /** Display name for the imported record. */
  suggestedName: string;
  /** Delete `sourcePath` after a successful import (it is our cache copy). */
  temporary: boolean;
}

/**
 * Starts listening for intercepted documents.
 *
 * @param onFile Called for every incoming document (cold + warm start).
 * @returns Unsubscribe function; safe to call more than once.
 */
export function startIncomingIntentListener(
  onFile: (file: IncomingFile) => void,
): () => void {
  // Guard for environments without the native module (Jest, future iOS).
  if (incomingIntentNative === undefined) {
    return () => undefined;
  }

  let cancelled = false;

  const handlePayload = (payload: IncomingIntentPayload | null) => {
    if (cancelled || payload === null || !payload.path) {
      return;
    }
    onFile({
      sourcePath: payload.path,
      suggestedName: payload.displayName,
      temporary: payload.temporary,
    });
  };

  // Warm start: native side emits through DeviceEventEmitter.
  const subscription = DeviceEventEmitter.addListener(
    INCOMING_INTENT_EVENT,
    handlePayload,
  );

  // Cold start: ask for the launching intent exactly once. The race with a
  // warm-start event is harmless — both payloads simply import (the Sandbox
  // gives the second copy a unique name).
  incomingIntentNative
    .getInitialFile()
    .then(handlePayload)
    .catch(err => console.warn('[IncomingIntent] getInitialFile failed', err));

  return () => {
    cancelled = true;
    subscription.remove();
  };
}
