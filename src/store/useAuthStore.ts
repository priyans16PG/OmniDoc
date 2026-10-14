/**
 * OmniDoc — src/store/useAuthStore.ts
 *
 * Observable Google-account state for the UI (header button + sync engine).
 * The credential itself NEVER lives here — tokens are fetched on demand by
 * GoogleAuthService and held only for the duration of a request.
 */
import { create } from 'zustand';

export type AuthStatus =
  /** GOOGLE_WEB_CLIENT_ID not filled in — Drive features are hidden. */
  | 'not-configured'
  /** No Google account linked (yet). */
  | 'signed-out'
  /** An account is linked; tokens are fetched on demand. */
  | 'signed-in';

export interface LinkedAccount {
  email: string;
  name: string | null;
}

interface AuthStoreState {
  status: AuthStatus;
  account: LinkedAccount | null;

  setStatus: (status: AuthStatus) => void;
  setAccount: (account: LinkedAccount) => void;
  clearAccount: () => void;
}

export const useAuthStore = create<AuthStoreState>()(set => ({
  // The boot sequence (App.tsx → configureGoogleAuth) downgrades this to
  // 'not-configured' when the client ID is still a placeholder.
  status: 'signed-out',
  account: null,

  setStatus: status => {
    set({ status });
  },
  setAccount: account => {
    set({ status: 'signed-in', account });
  },
  clearAccount: () => {
    set({ status: 'signed-out', account: null });
  },
}));
