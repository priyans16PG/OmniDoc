/**
 * OmniDoc — src/components/RenamePromptModal.tsx
 *
 * The "name this document" dialog shown before a new copy is saved:
 *   - the input is prefilled with the suggested name (always editable),
 *   - the primary button reads **Skip** while the name is untouched and
 *     flips to **Rename** the moment the user edits it (product spec),
 *   - Skip keeps the original name; Rename applies the typed one.
 *
 * Both choices SAVE the document — there is no cancel path: a scan was
 * already taken / a file was already handed to us by the OS.
 */
import React, { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { splitFileName } from '../core/files/fileMeta';
import { useSettingsStore } from '../store/useSettingsStore';
import { paletteFor } from '../theme/palette';

interface RenamePromptModalProps {
  /** null = hidden; otherwise the suggested name to prefill. */
  originalName: string | null;
  /** Called with the final name (original on Skip, typed on Rename). */
  onDecide: (chosenName: string) => void;
}

export function RenamePromptModal({ originalName, onDecide }: RenamePromptModalProps) {
  const insets = useSafeAreaInsets();
  const systemScheme = useColorScheme();
  const themePreference = useSettingsStore(state => state.themePreference);
  const palette = paletteFor(themePreference, systemScheme);

  const [stem, setStem] = useState('');

  // Re-prefill whenever a new prompt is shown: only the STEM is editable —
  // the extension (.pdf / .docx / …) is locked and shown as a suffix chip.
  const parts = splitFileName(originalName ?? '');
  useEffect(() => {
    if (originalName !== null) {
      setStem(parts.stem);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [originalName]);

  const visible = originalName !== null;
  const trimmed = stem.trim();
  /** User actually changed the name (extension excluded) → "Rename". */
  const edited = trimmed !== '' && trimmed !== parts.stem;

  const decide = () => {
    if (originalName === null) {
      return;
    }
    let finalStem = edited ? trimmed : parts.stem;
    // If the typed stem already ends with the extension, don't double it.
    if (
      parts.extension !== '' &&
      finalStem.toLowerCase().endsWith(parts.extension.toLowerCase())
    ) {
      finalStem = finalStem.slice(0, -parts.extension.length);
    }
    onDecide(finalStem + parts.extension);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={decide}>
      {/* Card lives near the TOP: Android Modals don't resize for the
          keyboard, so a bottom sheet would hide behind it. */}
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.backdrop}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={decide} />
        <View
          style={[
            styles.card,
            {
              backgroundColor: palette.surface,
              borderColor: palette.border,
              marginTop: insets.top + 24,
            },
          ]}
        >
          <Text style={[styles.title, { color: palette.text }]}>Name this document</Text>
          <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
            This copy will be saved to your device and backed up to Google Drive.
          </Text>

          <View
            style={[
              styles.nameRow,
              { borderColor: palette.border, backgroundColor: palette.background },
            ]}
          >
            <TextInput
              value={stem}
              onChangeText={setStem}
              maxLength={80}
              selectTextOnFocus
              onSubmitEditing={decide}
              placeholder="Document name"
              placeholderTextColor={palette.textSecondary}
              style={[styles.input, { color: palette.text }]}
            />
            {parts.extension !== '' && (
              // Locked extension — visible but never editable.
              <Text style={[styles.extension, { color: palette.textSecondary }]}>
                {parts.extension}
              </Text>
            )}
          </View>

          <Pressable
            onPress={decide}
            style={({ pressed }) => [
              styles.button,
              { backgroundColor: palette.accent, opacity: pressed ? 0.85 : 1 },
            ]}
            accessibilityRole="button"
            accessibilityLabel={edited ? 'Rename document' : 'Skip renaming'}
          >
            <Text style={[styles.buttonLabel, { color: palette.onAccent }]}>
              {edited ? 'Rename' : 'Skip'}
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-start',
    paddingHorizontal: 16,
  },
  card: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 20,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 16,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingHorizontal: 14,
    marginBottom: 16,
  },
  input: {
    flex: 1,
    paddingVertical: 12,
    fontSize: 15,
  },
  extension: {
    fontSize: 15,
    fontWeight: '600',
    paddingLeft: 6,
  },
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 13,
    borderRadius: 12,
  },
  buttonLabel: {
    fontSize: 15,
    fontWeight: '700',
  },
});
