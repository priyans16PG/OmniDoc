/**
 * OmniDoc — src/core/interception/nativeBridge.ts
 *
 * Typed accessor for the Android native module `IncomingIntent`
 * (see android/.../IncomingIntentModule.kt). Kept in its own file so the
 * rest of the app never imports react-native's NativeModules directly and
 * the payload shape has a single source of truth.
 */
import { NativeModules, Platform } from 'react-native';

/** Payload emitted by the native module for every intercepted document. */
export interface IncomingIntentPayload {
  /** Real file path — a cache copy owned by us (safe to delete). */
  path: string;
  /** Provider-reported display name, already sanitized natively. */
  displayName: string;
  /** Best-effort mime type (may be empty). */
  mimeType: string;
  sizeBytes: number;
  /** True when `path` is our temp copy and should be deleted after import. */
  temporary: boolean;
}

interface IncomingIntentNativeModule {
  getInitialFile(): Promise<IncomingIntentPayload | null>;
}

/**
 * Undefined on unsupported platforms (iOS until its module lands, Jest) —
 * every caller must no-op gracefully when this is falsy.
 */
export const incomingIntentNative =
  Platform.OS === 'android'
    ? (NativeModules.IncomingIntent as IncomingIntentNativeModule | undefined)
    : undefined;

/** JS-side name of the warm-start event emitted by the native module. */
export const INCOMING_INTENT_EVENT = 'omnidocIncomingIntent';
