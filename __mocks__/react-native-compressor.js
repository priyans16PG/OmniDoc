/**
 * Jest manual mock for `react-native-compressor` (automatic).
 * `Compressor.Image.compress` is a jest.fn — tests set outputs per scenario.
 */

const Compressor = {
  Image: {
    compress: jest.fn(),
  },
  Video: {
    compress: jest.fn(),
  },
  File: {
    compress: jest.fn(),
  },
};

module.exports = {
  __esModule: true,
  default: Compressor,
  Compressor,
};
