/**
 * OmniDoc — src/components/SyncBadge.tsx
 *
 * Small status pill shown on every file row, translating the record's
 * `syncStatus` into a label + color. Colors are mid-tone so they read on
 * both the light and dark palette.
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { SyncStatus } from '../core/files/types';

const STATUS_PRESETS: Record<SyncStatus, { label: string; color: string }> = {
  local: { label: 'On device', color: '#6B7280' },
  pending: { label: 'Waiting', color: '#D97706' },
  syncing: { label: 'Syncing', color: '#2563EB' },
  success: { label: 'Backed up', color: '#16A34A' },
  failed: { label: 'Sync failed', color: '#DC2626' },
};

interface SyncBadgeProps {
  status: SyncStatus;
}

export const SyncBadge = React.memo(function SyncBadge({ status }: SyncBadgeProps) {
  const preset = STATUS_PRESETS[status];
  return (
    // "1F" hex suffix = ~12% alpha wash of the status color for the pill.
    <View style={[styles.pill, { backgroundColor: `${preset.color}1F` }]}>
      <View style={[styles.dot, { backgroundColor: preset.color }]} />
      <Text style={[styles.label, { color: preset.color }]}>{preset.label}</Text>
    </View>
  );
});

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  label: {
    fontSize: 11,
    fontWeight: '600',
  },
});
