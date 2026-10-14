/**
 * OmniDoc — src/config/googleAuth.ts
 *
 * Google OAuth configuration. ONE value is app-specific and must be filled
 * in by the developer: the OAuth **Web client ID** from Google Cloud Console
 * (the Drive REST calls authenticate with access tokens minted through it).
 *
 * Setup checklist (see project README / Phase 3 notes):
 *   1. console.cloud.google.com → create/select a project.
 *   2. OAuth consent screen → External → add yourself as a test user.
 *   3. Credentials → "Create credentials → OAuth client ID" twice:
 *        a. Type "Web application"            → paste its ID below.
 *        b. Type "Android", package `com.omnidoc`, SHA-1 of BOTH the debug
 *           and the release keystore (keytool -list -v -keystore ...).
 *   4. Rebuild the app (native config is baked at build time on Android).
 */
import { GOOGLE_DRIVE_SCOPE } from './constants';


export const GOOGLE_WEB_CLIENT_ID = '124683227655-8a5j51trn8v4amvh8rko6c6dgf23csjn.apps.googleusercontent.com';

/** Extra scopes on top of the library's default email/profile scopes. */
export const GOOGLE_AUTH_SCOPES = [GOOGLE_DRIVE_SCOPE];

/** True when the OAuth client ID has been filled in. */
export function isGoogleAuthConfigured(): boolean {
  return GOOGLE_WEB_CLIENT_ID.length > 20;
}
