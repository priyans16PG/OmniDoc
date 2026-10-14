/**
 * OmniDoc — src/components/ErrorBoundary.tsx
 *
 * Last line of defense around the whole app: an unexpected render crash
 * shows a human-readable screen instead of a white one.
 *
 * `componentDidCatch` is the designated place to plug in a real crash
 * reporter (Sentry / Crashlytics) in a later phase.
 */
import React from 'react';
import { DevSettings, StyleSheet, Text, View } from 'react-native';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  React.PropsWithChildren,
  ErrorBoundaryState
> {
  override state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : String(error),
    };
  }

  override componentDidCatch(error: unknown): void {
    console.error('[OmniDoc] Uncaught render error:', error);
  }

  override render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Something went wrong</Text>
        <Text style={styles.message}>{this.state.message}</Text>
        {/* DevSettings.reload() restarts the JS bundle (dev & Expo-style reload). */}
        <Text onPress={() => DevSettings.reload()} style={styles.retry}>
          Reload app
        </Text>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0B0F19',
    justifyContent: 'center',
    padding: 32,
  },
  title: {
    color: '#F3F4F6',
    fontSize: 20,
    fontWeight: '700',
  },
  message: {
    color: '#9CA3AF',
    fontSize: 14,
    lineHeight: 20,
    marginTop: 12,
  },
  retry: {
    color: '#818CF8',
    fontSize: 16,
    fontWeight: '600',
    marginTop: 24,
  },
});
