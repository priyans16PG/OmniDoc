/**
 * OmniDoc — src/components/SyncStatusButton.tsx
 *
 * The header's cloud button — the entire Google Drive surface of Phase 3:
 *
 *   not configured → gray cloud, tap shows the setup checklist
 *   signed out     → cloud, tap starts the interactive Google sign-in
 *   signed in      → accent circle with the account's initial; tap opens
 *                    account / "Sync now" / "Sign out"
 *   uploading      → spinner while the engine drains the queue
 *
 * Tapping never blocks the UI: sign-in and manual syncs are async and the
 * per-file states arrive through the stores.
 */
import React from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text } from 'react-native';
import { isGoogleAuthConfigured } from '../config/googleAuth';
import {
  signInInteractive,
  signOutFromGoogle,
} from '../core/auth/GoogleAuthService';
import { syncNow } from '../core/sync/SyncEngine';
import { useAuthStore } from '../store/useAuthStore';
import { useSyncStore } from '../store/useSyncStore';
import type { Palette } from '../theme/palette';

interface SyncStatusButtonProps {
  palette: Palette;
}

export function SyncStatusButton({ palette }: SyncStatusButtonProps) {
  const status = useAuthStore(state => state.status);
  const account = useAuthStore(state => state.account);
  const isUploading = useSyncStore(state => state.isUploading);

  const handlePress = () => {
    if (!isGoogleAuthConfigured()) {
      Alert.alert(
        'Cloud sync not configured',
        'Add your Google OAuth Web Client ID in src/config/googleAuth.ts ' +
          '(and register this app in Google Cloud Console) to enable ' +
          'automatic Drive backup.',
      );
      return;
    }
    if (status !== 'signed-in') {
      void signInInteractive().then(result => {
        if (result.kind === 'success') {
          // Linked: drain the queue that piled up while signed out.
          syncNow();
        } else if (result.kind === 'error') {
          Alert.alert('Sign-in failed', result.message);
        }
        // 'cancelled' and 'unconfigured' need no dialog.
      });
      return;
    }
    Alert.alert(
      'Google Drive',
      `Syncing as ${account?.email ?? 'unknown account'}`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sync now', onPress: syncNow },
        {
          text: 'Sign out',
          style: 'destructive',
          onPress: () => {
            void signOutFromGoogle();
          },
        },
      ],
    );
  };

  const label = status === 'signed-in' ? (account?.email ?? '?').charAt(1).toUpperCase() : '☁️';

  return (
    <Pressable
      onPress={handlePress}
      style={({ pressed }) => [
        styles.button,
        {
          borderColor: palette.border,
          backgroundColor:
            status === 'signed-in' ? palette.accent : palette.surface,
          opacity: pressed ? 0.85 : 1,
        },
      ]}
      accessibilityRole="button"
      accessibilityLabel={
        status === 'signed-in' ? 'Google Drive account options' : 'Sign in to Google Drive'
      }
    >
      {isUploading ? (
        <ActivityIndicator
          size="small"
          color={status === 'signed-in' ? palette.onAccent : palette.accent}
        />
      ) : (
        <Text
          style={
            status === 'signed-in'
              ? [styles.initial, { color: palette.onAccent }]
              : styles.cloud
          }
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cloud: {
    fontSize: 16,
  },
  initial: {
    fontSize: 16,
    fontWeight: '700',
  },
});
