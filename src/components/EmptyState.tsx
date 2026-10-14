/**
 * OmniDoc — src/components/EmptyState.tsx
 *
 * Shown when the sandbox has no documents. The call-to-action generates a
 * REAL PDF on disk (see seedDemoPdf.ts) — per project rules there is no mock
 * data anywhere in the demo.
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Palette } from '../theme/palette';

interface EmptyStateProps {
  palette: Palette;
  /** Disables the CTA while a file-system operation is running. */
  disabled: boolean;
  onGenerateSample: () => void;
}

export function EmptyState({ palette, disabled, onGenerateSample }: EmptyStateProps) {
  return (
    <View style={styles.container}>
      <Text style={styles.glyph}>🗂️</Text>
      <Text style={[styles.title, { color: palette.text }]}>No documents yet</Text>
      <Text style={[styles.body, { color: palette.textSecondary }]}>
        Everything you open, scan or import lands here. Generate a real sample
        PDF on this device to see the list in action.
      </Text>
      <Pressable
        onPress={onGenerateSample}
        disabled={disabled}
        style={({ pressed }) => [
          styles.button,
          {
            backgroundColor: palette.accent,
            opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
          },
        ]}
        accessibilityRole="button"
        accessibilityLabel="Generate sample PDF"
      >
        <Text style={[styles.buttonLabel, { color: palette.onAccent }]}>
          {disabled ? 'Working…' : 'Generate sample PDF'}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    paddingVertical: 40,
  },
  glyph: {
    fontSize: 56,
    marginBottom: 12,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 8,
  },
  body: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 20,
  },
  button: {
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 12,
  },
  buttonLabel: {
    fontSize: 15,
    fontWeight: '600',
  },
});
