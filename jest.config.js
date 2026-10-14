module.exports = {
  preset: '@react-native/jest-preset',

  // @react-navigation/* and react-native-screens ship untranspiled ESM,
  // which babel-jest skips by default — the negative lookahead re-includes
  // them (plus RN itself, keeping the preset's default behaviour intact).
  transformIgnorePatterns: [
    'node_modules/(?!(jest-)?react-native|@react-native(-community)?|@react-navigation|react-native-screens|react-native-pdf|react-native-blob-util|react-native-compressor|react-native-document-scanner-plugin|xlsx|mammoth|react-native-render-html)',
  ],
};
