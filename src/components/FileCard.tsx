/**
 * OmniDoc — src/components/FileCard.tsx
 *
 * One row in the Recents list. Memoized with React.memo: the screen passes
 * stable (useCallback) handlers and a stable palette object, so a syncStatus
 * patch from the sync engine re-renders exactly one row.
 *
 * Tap  → reserved for the Reader (Phase 4), currently a no-op handler.
 * Hold → delete confirmation. The dialog itself lives in the screen (which
 *        owns the flow); the card only reports the intent.
 */
import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { kindLabel, sourceLabel } from '../core/files/fileMeta';
import type { FileKind, FileRecord } from '../core/files/types';
import type { Palette } from '../theme/palette';
import { formatBytes, formatRelative } from '../utils/format';
import { SyncBadge } from './SyncBadge';

/** Emoji glyphs — zero native dependencies; a vector-icon set can replace these later. */
const KIND_GLYPHS: Record<FileKind, string> = {
  pdf: '📄',
  image: '🖼️',
  document: '📝',
  spreadsheet: '📊',
  presentation: '📽️',
  ebook: '📚',
  code: '⌨️',
  design: '🎨',
  unknown: '📎',
};

interface FileCardProps {
  record: FileRecord;
  palette: Palette;
  /** Called on tap — wired to the Reader in Phase 4. */
  onPress?: (record: FileRecord) => void;
  /** Called on long-press — the screen owns the delete confirmation. */
  onDeleteRequest: (record: FileRecord) => void;
}

export const FileCard = React.memo(function FileCard({
  record,
  palette,
  onPress,
  onDeleteRequest,
}: FileCardProps) {
  /**
   * Preview source priority: rendered PDF page preview → the image itself →
   * kind glyph. The preview panel is intentionally tall (see spec: "more
   * height so the preview views better").
   */
  const previewUri =
    record.thumbnailPath !== undefined
      ? `file://${record.thumbnailPath}`
      : record.kind === 'image'
        ? `file://${record.path}`
        : null;

  return (
    <Pressable
      android_ripple={{ color: palette.border }}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: palette.surface,
          borderColor: palette.border,
          opacity: pressed ? 0.9 : 1,
        },
      ]}
      onPress={onPress ? () => onPress(record) : undefined}
      onLongPress={() => onDeleteRequest(record)}
      accessibilityRole="button"
      accessibilityLabel={`${record.name}, ${formatBytes(record.sizeBytes)}`}
    >
      <View
        style={[
          styles.previewWrap,
          { backgroundColor: palette.isDark ? '#0E131D' : '#FAFAFC', borderColor: palette.border },
        ]}
      >
        {previewUri !== null ? (
          <Image
            source={{ uri: previewUri }}
            style={styles.previewImage}
            resizeMode="cover"
            accessibilityLabel={`${record.name} preview`}
          />
        ) : (
          <Text style={styles.icon}>{KIND_GLYPHS[record.kind]}</Text>
        )}
      </View>
      <View style={styles.middle}>
        <Text style={[styles.name, { color: palette.text }]} numberOfLines={2}>
          {record.name}
        </Text>
        <Text style={[styles.meta, { color: palette.textSecondary }]} numberOfLines={1}>
          {`${formatBytes(record.sizeBytes)} · ${formatRelative(record.modifiedAt)}`}
        </Text>
        {/* Detail chips: file type + where this copy came from. */}
        <View style={styles.chipRow}>
          <View style={[styles.chip, { backgroundColor: palette.background }]}>
            <Text style={[styles.chipText, { color: palette.textSecondary }]}>
              {kindLabel(record.kind)}
            </Text>
          </View>
          <View style={[styles.chip, { backgroundColor: palette.background }]}>
            <Text style={[styles.chipText, { color: palette.textSecondary }]}>
              {sourceLabel(record.source)}
            </Text>
          </View>
        </View>
        <View style={styles.badgeRow}>
          <SyncBadge status={record.syncStatus} />
        </View>
        {record.syncStatus === 'failed' && record.syncError !== undefined && (
          // Failed syncs explain themselves right on the card.
          <Text style={[styles.syncError, { color: palette.danger }]} numberOfLines={2}>
            {`⚠️ ${record.syncError}`}
          </Text>
        )}
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    marginBottom: 12,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
  },
  previewWrap: {
    width: 72,
    height: 96,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  icon: {
    fontSize: 26,
  },
  middle: {
    flex: 1,
  },
  name: {
    fontSize: 15,
    fontWeight: '600',
    lineHeight: 20,
  },
  meta: {
    fontSize: 12,
    marginTop: 4,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  chip: {
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  chipText: {
    fontSize: 10.5,
    fontWeight: '600',
  },
  badgeRow: {
    flexDirection: 'row',
    marginTop: 8,
  },
  syncError: {
    fontSize: 11,
    lineHeight: 15,
    marginTop: 6,
  },
});
