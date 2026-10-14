/**
 * OmniDoc — src/screens/HomeScreen.tsx
 *
 * "Home / Recents" — the launch screen. Renders the sandbox file index
 * (MMKV → Zustand) as a FlatList with:
 *   - theme + sort toggles in the header,
 *   - a dismissible error banner for file-system failures,
 *   - long-press-to-delete with confirmation,
 *   - a "Create new" FAB that will host the scanner flow (Phase 4).
 *
 * Performance notes (deliberate, interview-worthy):
 *   - rows are memoized components (FileCard),
 *   - all callbacks passed to the list are useCallback-stable,
 *   - sorting always copies the array — the underlying records keep their
 *     identity, so a syncStatus patch re-renders one row, not the list.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  ToastAndroid,
  View,
  useColorScheme,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { APP_NAME } from '../config/constants';
import { EmptyState } from '../components/EmptyState';
import { FileCard } from '../components/FileCard';
import { SyncStatusButton } from '../components/SyncStatusButton';
import type { FileRecord } from '../core/files/types';
import { removeTempFile } from '../core/files/Sandbox';
import { scanAndComposePdf } from '../core/scan/ScannerService';
import { notifyNewPendingFile } from '../core/sync/SyncEngine';
import { requestRename } from '../core/rename/RenameRequestService';
import { useDocStore } from '../store/useDocStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { paletteFor } from '../theme/palette';
import { filterFilesByQuery } from '../core/files/search';
import { seedDemoDocument } from '../utils/seedDemoPdf';
import { syncNow } from '../core/sync/SyncEngine';
import type { RootStackParamList } from '../navigation/types';

const THEME_BUTTON_GLYPHS = {
  light: '☀️',
  dark: '🌙',
  system: '📱',
} as const;

const SORT_BUTTON_LABELS = {
  recent: 'Recent',
  name: 'Name',
} as const;

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const systemScheme = useColorScheme();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  // --- settings -----------------------------------------------------------
  const themePreference = useSettingsStore(state => state.themePreference);
  const cycleThemePreference = useSettingsStore(state => state.cycleThemePreference);
  const sortOrder = useSettingsStore(state => state.sortOrder);
  const cycleSortOrder = useSettingsStore(state => state.cycleSortOrder);
  const hasSeededDemoDoc = useSettingsStore(state => state.hasSeededDemoDoc);
  const markDemoDocSeeded = useSettingsStore(state => state.markDemoDocSeeded);

  // --- documents ----------------------------------------------------------
  const files = useDocStore(state => state.files);
  const isBusy = useDocStore(state => state.isBusy);
  const lastError = useDocStore(state => state.lastError);
  const removeFile = useDocStore(state => state.removeFile);
  const dismissError = useDocStore(state => state.dismissError);

  const palette = useMemo(
    () => paletteFor(themePreference, systemScheme),
    [themePreference, systemScheme],
  );

  const [isSeeding, setIsSeeding] = useState(false);
  /** True while the scanner camera / compression / PDF compose pipeline runs. */
  const [isScanning, setIsScanning] = useState(false);
  /** Live search text — filters the list by document name. */
  const [searchQuery, setSearchQuery] = useState('');

  // Sorted copy for rendering; `files` itself stays untouched so record
  // object identity (and thus row memoization) survives a re-sort.
  const sortedFiles = useMemo(() => {
    const copy = [...files];
    copy.sort(
      sortOrder === 'name'
        ? (a, b) => a.name.localeCompare(b.name)
        : (a, b) => b.modifiedAt - a.modifiedAt,
    );
    return copy;
  }, [files, sortOrder]);

  // The search query narrows the sorted list by name substring.
  const isFiltering = searchQuery.trim() !== '';
  const visibleFiles = useMemo(
    () => filterFilesByQuery(sortedFiles, searchQuery),
    [sortedFiles, searchQuery],
  );

  // One-time demo seed on very first launch — DEV BUILDS ONLY. Production
  // installs start with an empty list; the EmptyState CTA ("Generate sample
  // PDF") remains available everywhere as a manual, user-initiated action.
  // The flag flips BEFORE the async work: even if the seed fails, we never
  // retry on every launch.
  useEffect(() => {
    if (hasSeededDemoDoc || !__DEV__) {
      return;
    }
    markDemoDocSeeded();
    setIsSeeding(true);
    seedDemoDocument()
      .catch(() => undefined) // failure already landed in the error banner
      .finally(() => setIsSeeding(false));
  }, [hasSeededDemoDoc, markDemoDocSeeded]);

  const handleGenerateSample = useCallback(async () => {
    setIsSeeding(true);
    const ok = await seedDemoDocument();
    setIsSeeding(false);
    if (!ok) {
      Alert.alert(
        'Could not create sample',
        useDocStore.getState().lastError ?? 'Unknown file system error.',
      );
    }
  }, []);

  /**
   * Phase 4 — "Create New": native scan → compress (70%, ≤1200px) → one
   * multi-page PDF → import through the regular Sandbox pipeline (source
   * 'scan', queued as 'pending') → straight to the Reader; the engine
   * uploads it in the background.
   */
  const handleCreateNew = useCallback(async () => {
    setIsScanning(true);
    const result = await scanAndComposePdf();
    if (result.kind !== 'success') {
      setIsScanning(false);
      if (result.kind === 'error') {
        Alert.alert('Scan failed', result.message);
      }
      return; // 'cancelled' — user closed the camera, nothing to do
    }

    // Rename-first (product spec): editable name + Skip/Rename button.
    const originalName = `Scan ${new Date().toLocaleString()}.pdf`;
    const chosenName = await requestRename(originalName);

    const record = await useDocStore
      .getState()
      .importFile(result.tempPdfPath, chosenName, 'pending', {
        skipDedup: chosenName !== originalName,
      });
    // The composed PDF is scratch — the sandbox copy is authoritative.
    await removeTempFile(result.tempPdfPath).catch(() => undefined);

    setIsScanning(false);
    if (record === null) {
      Alert.alert(
        'Import failed',
        useDocStore.getState().lastError ?? 'The scanned document could not be saved.',
      );
      return;
    }
    if (Platform.OS === 'android') {
      ToastAndroid.show(`Saved ${result.pageCount} page(s) — syncing…`, ToastAndroid.SHORT);
    }
    notifyNewPendingFile();
    navigation.navigate('Reader', { fileId: record.id });
  }, [navigation]);

  const handleDeleteRequest = useCallback(
    (record: FileRecord) => {
      Alert.alert(
        'Delete file?',
        `"${record.name}" will be removed from OmniDoc.\n\nCloud copies (if already synced) are kept.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: () => {
              void removeFile(record.id).then(ok => {
                if (!ok) {
                  Alert.alert(
                    'Delete failed',
                    useDocStore.getState().lastError ?? 'The file could not be removed.',
                  );
                }
              });
            },
          },
        ],
      );
    },
    [removeFile],
  );

  const handlePressFile = useCallback(
    (record: FileRecord) => {
      // ONE-TAP retry for failed syncs (requeue + toast — no dialog).
      if (record.syncStatus === 'failed') {
        useDocStore.getState().applyPatch(record.id, {
          syncStatus: 'pending',
          syncError: undefined,
        });
        syncNow();
        if (Platform.OS === 'android') {
          ToastAndroid.show(`Retrying "${record.name}"…`, ToastAndroid.SHORT);
        }
        return;
      }
      // Everything else opens the Phase 4 Reader (PDF pages, images…).
      navigation.navigate('Reader', { fileId: record.id });
    },
    [navigation],
  );

  return (
    <View style={[styles.root, { backgroundColor: palette.background }]}>
      <StatusBar barStyle={palette.isDark ? 'light-content' : 'dark-content'} />

      {/* ---------------------------------------------------------------- */}
      {/* Header                                                            */}
      {/* ---------------------------------------------------------------- */}
      <View
        style={[
          styles.header,
          {
            paddingTop: insets.top + 8,
            backgroundColor: palette.surface,
            borderBottomColor: palette.border,
          },
        ]}
      >
        <View style={styles.headerTextBlock}>
          <Text style={[styles.title, { color: palette.text }]}>{APP_NAME}</Text>
          <Text style={[styles.subtitle, { color: palette.textSecondary }]}>
            {isFiltering
              ? `${visibleFiles.length} of ${files.length} ${files.length === 1 ? 'document' : 'documents'}`
              : `${files.length} ${files.length === 1 ? 'document' : 'documents'} · stored on this device`}
          </Text>
        </View>

        {/* Phase 3: Google Drive status / sign-in */}
        <SyncStatusButton palette={palette} />

        <Pressable
          onPress={cycleThemePreference}
          style={[styles.headerButton, { borderColor: palette.border }]}
          accessibilityRole="button"
          accessibilityLabel="Change theme"
        >
          <Text style={styles.headerButtonGlyph}>
            {THEME_BUTTON_GLYPHS[themePreference]}
          </Text>
        </Pressable>

        <Pressable
          onPress={cycleSortOrder}
          style={[styles.headerButton, styles.sortButton, { borderColor: palette.border }]}
          accessibilityRole="button"
          accessibilityLabel="Change sort order"
        >
          <Text style={[styles.sortButtonLabel, { color: palette.text }]}>
            {`⇅ ${SORT_BUTTON_LABELS[sortOrder]}`}
          </Text>
        </Pressable>
      </View>

      {/* ---------------------------------------------------------------- */}
      {/* Search bar                                                        */}
      {/* ---------------------------------------------------------------- */}
      <View
        style={[
          styles.searchBar,
          {
            backgroundColor: palette.surface,
            borderColor: palette.border,
            marginTop: 10,
            marginHorizontal: 16,
          },
        ]}
      >
        <Text style={styles.searchGlyph}>🔍</Text>
        <TextInput
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search documents"
          placeholderTextColor={palette.textSecondary}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          style={[styles.searchInput, { color: palette.text }]}
        />
        {isFiltering && (
          <Pressable
            onPress={() => setSearchQuery('')}
            style={styles.searchClear}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
          >
            <Text style={[styles.searchClearText, { color: palette.textSecondary }]}>✕</Text>
          </Pressable>
        )}
      </View>

      {/* ---------------------------------------------------------------- */}
      {/* Error banner (file-system failures surface here, not as toasts)   */}
      {/* ---------------------------------------------------------------- */}
      {lastError !== null && (
        <Pressable
          onPress={dismissError}
          style={[styles.errorBanner, { backgroundColor: palette.dangerSoft }]}
          accessibilityRole="alert"
        >
          <Text style={[styles.errorText, { color: palette.danger }]} numberOfLines={2}>
            {`⚠️ ${lastError} — tap to dismiss`}
          </Text>
        </Pressable>
      )}

      {/* ---------------------------------------------------------------- */}
      {/* Recents list                                                      */}
      {/* ---------------------------------------------------------------- */}
      <FlatList
        data={visibleFiles}
        keyExtractor={item => item.id}
        renderItem={({ item }) => (
          <FileCard
            record={item}
            palette={palette}
            onPress={handlePressFile}
            onDeleteRequest={handleDeleteRequest}
          />
        )}
        ListEmptyComponent={
          isFiltering ? (
            // Searching but nothing matched — distinct from the empty-library state.
            <View style={styles.noResults}>
              <Text style={styles.noResultsGlyph}>🔍</Text>
              <Text style={[styles.noResultsTitle, { color: palette.text }]}>No matches</Text>
              <Text style={[styles.noResultsBody, { color: palette.textSecondary }]}>
                {`No documents match "${searchQuery.trim()}".`}
              </Text>
              <Pressable
                onPress={() => setSearchQuery('')}
                style={({ pressed }) => [
                  styles.noResultsButton,
                  { backgroundColor: palette.accent, opacity: pressed ? 0.85 : 1 },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
              >
                <Text style={[styles.noResultsButtonLabel, { color: palette.onAccent }]}>
                  Clear search
                </Text>
              </Pressable>
            </View>
          ) : (
            <EmptyState
              palette={palette}
              disabled={isSeeding || isBusy}
              onGenerateSample={() => void handleGenerateSample()}
            />
          )
        }
        contentContainerStyle={styles.listContent}
        style={styles.list}
        initialNumToRender={12}
        maxToRenderPerBatch={12}
        removeClippedSubviews
      />

      {/* ---------------------------------------------------------------- */}
      {/* Create-new FAB — hosts the scanner flow in Phase 4                */}
      {/* ---------------------------------------------------------------- */}
      <Pressable
        style={[styles.fab, { backgroundColor: palette.accent, bottom: insets.bottom + 20 }]}
        onPress={() => void handleCreateNew()}
        accessibilityRole="button"
        accessibilityLabel="Scan a new document"
      >
        <Text style={[styles.fabGlyph, { color: palette.onAccent }]}>＋</Text>
      </Pressable>

      {/* Floating "working" pill while scanner/import/delete operations run */}
      {(isSeeding || isBusy || isScanning) && (
        <View
          pointerEvents="none"
          style={[
            styles.busyPill,
            {
              backgroundColor: palette.surface,
              borderColor: palette.border,
              bottom: insets.bottom + 28,
            },
          ]}
        >
          <ActivityIndicator size="small" color={palette.accent} />
          <Text style={[styles.busyText, { color: palette.textSecondary }]}>Working…</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTextBlock: {
    flex: 1,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  subtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  headerButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sortButton: {
    width: undefined,
    paddingHorizontal: 12,
  },
  sortButtonLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  headerButtonGlyph: {
    fontSize: 16,
  },
  errorBanner: {
    marginHorizontal: 16,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  errorText: {
    fontSize: 12,
    fontWeight: '600',
  },
  list: {
    flex: 1,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  searchGlyph: {
    fontSize: 14,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 0,
  },
  searchClear: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchClearText: {
    fontSize: 13,
    fontWeight: '700',
  },
  noResults: {
    alignItems: 'center',
    paddingVertical: 40,
    paddingHorizontal: 32,
  },
  noResultsGlyph: {
    fontSize: 40,
    marginBottom: 10,
  },
  noResultsTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 6,
  },
  noResultsBody: {
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 16,
  },
  noResultsButton: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
  },
  noResultsButtonLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  listContent: {
    flexGrow: 1,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  fab: {
    position: 'absolute',
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  fabGlyph: {
    fontSize: 28,
    lineHeight: 32,
  },
  busyPill: {
    position: 'absolute',
    left: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
  },
  busyText: {
    fontSize: 12,
    fontWeight: '600',
  },
});
