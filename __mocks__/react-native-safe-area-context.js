/**
 * Jest manual mock for `react-native-safe-area-context`.
 *
 * The real SafeAreaProvider gates child rendering on a native onLayout
 * measurement, which never fires under react-test-renderer — so mounting
 * the app in tests would silently render nothing. This mock renders
 * children synchronously and hands back zero insets, which is all the UI
 * logic under test needs.
 *
 * The raw React contexts are exported too: third-party components
 * (@react-navigation/elements) consume them directly, and an undefined
 * context object would crash React's useContext.
 */

const React = require('react');

const ZERO_INSETS = { top: 0, bottom: 0, left: 0, right: 0 };
const ZERO_FRAME = { x: 0, y: 0, width: 390, height: 844 };

const SafeAreaInsetsContext = React.createContext(ZERO_INSETS);
const SafeAreaFrameContext = React.createContext(ZERO_FRAME);

module.exports = {
  SafeAreaProvider: props =>
    React.createElement(React.Fragment, null, props.children),

  SafeAreaView: props => React.createElement('View', props, props.children),

  SafeAreaInsetsContext,
  SafeAreaFrameContext,

  useSafeAreaInsets: () => ZERO_INSETS,

  useSafeAreaFrame: () => ZERO_FRAME,

  initialWindowMetrics: {
    frame: ZERO_FRAME,
    insets: ZERO_INSETS,
  },
};
