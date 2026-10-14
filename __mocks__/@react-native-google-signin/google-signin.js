/**
 * Jest manual mock for `@react-native-google-signin/google-signin`
 * (node_modules mock — applied automatically). The real module touches the
 * TurboModule registry at import time, which does not exist under Jest.
 *
 * All methods are jest.fn() — tests configure return values per scenario.
 */

const GoogleSignin = {
  configure: jest.fn(),
  hasPlayServices: jest.fn(async () => undefined),
  // Sane defaults so un-mocked calls never resolve `undefined`.
  signIn: jest.fn(async () => ({ type: 'cancelled', data: null })),
  signInSilently: jest.fn(async () => ({
    type: 'noSavedCredentialFound',
    data: null,
  })),
  getTokens: jest.fn(async () => ({ idToken: 'test-id-token', accessToken: 'test-access-token' })),
  signOut: jest.fn(async () => null),
  getCurrentUser: jest.fn(() => null),
};

module.exports = {
  GoogleSignin,
  statusCodes: {
    SIGN_IN_CANCELLED: 'SIGN_IN_CANCELLED',
    IN_PROGRESS: 'IN_PROGRESS',
    PLAY_SERVICES_NOT_AVAILABLE: 'PLAY_SERVICES_NOT_AVAILABLE',
  },
};
