/**
 * OmniDoc — src/core/auth/GoogleAuthService.ts
 *
 * Owns the @react-native-google-signin/google-signin integration.
 *
 * Design rules:
 *   - The UI never calls GoogleSignin directly; it calls this service.
 *   - Tokens are fetched ON DEMAND (`getFreshAccessToken`) and never
 *     persisted — the library refreshes them under the hood via Credential
 *     Manager, and a 401 from Drive triggers a silent re-sign-in + one
 *     retry (see SyncEngine).
 *   - Every entry point degrades gracefully when the OAuth client ID is not
 *     configured yet or when Google Play Services are missing.
 */
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { Platform } from 'react-native';
import { GOOGLE_AUTH_SCOPES, GOOGLE_WEB_CLIENT_ID, isGoogleAuthConfigured } from '../../config/googleAuth';
import { useAuthStore } from '../../store/useAuthStore';

/** Result of the interactive sign-in flow, for the UI to branch on. */
export type InteractiveSignInResult =
  | { kind: 'success'; email: string; name: string | null }
  | { kind: 'cancelled' }
  | { kind: 'unconfigured' }
  | { kind: 'error'; message: string };

/**
 * Idempotent boot-time configuration. Must run before any other call.
 * @returns true when Drive features are usable (client ID configured).
 */
export function configureGoogleAuth(): boolean {
  if (!isGoogleAuthConfigured()) {
    useAuthStore.getState().setStatus('not-configured');
    return false;
  }
  GoogleSignin.configure({
    webClientId: GOOGLE_WEB_CLIENT_ID,
    scopes: GOOGLE_AUTH_SCOPES,
    // We call Drive directly from the app, so no server auth code is needed.
    offlineAccess: false,
  });
  return true;
}

/** Interactive sign-in (user tapped the cloud button). */
export async function signInInteractive(): Promise<InteractiveSignInResult> {
  if (!isGoogleAuthConfigured()) {
    return { kind: 'unconfigured' };
  }
  try {
    if (Platform.OS === 'android') {
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    }
    const response = await GoogleSignin.signIn();
    if (response.type !== 'success') {
      return { kind: 'cancelled' };
    }
    const account = {
      email: response.data.user.email,
      name: response.data.user.name,
    };
    useAuthStore.getState().setAccount(account);
    return { kind: 'success', ...account };
  } catch (err) {
    return { kind: 'error', message: describe(err) };
  }
}

/**
 * Silent sign-in — the Phase 3 spec's "if the token is expired, use
 * signInSilently() to refresh it". Resolves true when an account session
 * exists and the store was updated.
 */
export async function restoreSessionSilently(): Promise<boolean> {
  if (!isGoogleAuthConfigured()) {
    return false;
  }
  try {
    const response = await GoogleSignin.signInSilently();
    if (response.type !== 'success') {
      // 'noSavedCredentialFound' — normal for a fresh install.
      useAuthStore.getState().clearAccount();
      return false;
    }
    useAuthStore.getState().setAccount({
      email: response.data.user.email,
      name: response.data.user.name,
    });
    return true;
  } catch (err) {
    console.warn('[GoogleAuth] silent sign-in failed', err);
    return false;
  }
}

/**
 * Access token for Drive REST calls. Call per sync pass, not per file.
 * @returns null when no session exists / the call failed — the engine
 *   treats null as "cannot sync right now", NOT as a per-file failure.
 */
export async function getFreshAccessToken(): Promise<string | null> {
  if (!isGoogleAuthConfigured()) {
    return null;
  }
  try {
    // If the saved session is gone, this is a no-op that resolves false.
    await restoreSessionSilently();
    const tokens = await GoogleSignin.getTokens();
    return tokens.accessToken ?? null;
  } catch (err) {
    console.warn('[GoogleAuth] getTokens failed', err);
    return null;
  }
}

/** Revokes the local session (files already on Drive stay there). */
export async function signOutFromGoogle(): Promise<void> {
  try {
    await GoogleSignin.signOut();
  } finally {
    useAuthStore.getState().clearAccount();
  }
}

function describe(err: unknown): string {
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
}
