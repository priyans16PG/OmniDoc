/**
 * Jest manual mock for `react-native-pdf` (node_modules mock — automatic).
 * The real component boots a native PDF view; tests only need a stub that
 * accepts the same props.
 */
const React = require('react');

const Pdf = props => React.createElement('View', { testID: 'pdf-mock' }, null);

module.exports = { __esModule: true, default: Pdf };
