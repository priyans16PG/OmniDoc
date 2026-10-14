/**
 * OmniDoc — src/screens/ReaderScreen.tsx
 *
 * The document viewer, Phase 4 edition:
 *   - PDFs render through react-native-pdf: horizontal page swiping,
 *     fit-width pages, a floating "page x / y" indicator and a dark-mode
 *     toggle (dims the reading surface) — per the product spec.
 *   - Images still render natively via <Image>.
 *   - Non-renderable kinds (docx…) keep the informative placeholder.
 *
 * The screen reads the record from useDocStore (not a route param copy) so
 * a syncStatus patch from the SyncEngine re-renders the badge live.
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useColorScheme,
  useWindowDimensions,
  View,
} from 'react-native';
import Pdf from 'react-native-pdf';
import RenderHTML from 'react-native-render-html';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { SyncBadge } from '../components/SyncBadge';
import { previewStrategy } from '../core/files/fileMeta';
import type { FileRecord, FileKind } from '../core/files/types';
import {
  extractDocument,
  extractQuickLookPdfToTemp,
  readTextPreview,
  type ExtractedDocument,
  type TextPreviewResult,
} from '../core/thumbs/ThumbnailService';
import { parseSpreadsheetDetailed } from '../core/preview/SpreadsheetService';
import { docxToHtml } from '../core/preview/DocxService';
import { removeTempFile } from '../core/files/Sandbox';
import { useDocStore } from '../store/useDocStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { paletteFor } from '../theme/palette';
import { formatBytes, formatDate } from '../utils/format';
import type { RootStackParamList } from '../navigation/types';
import type { Palette } from '../theme/palette';

type ReaderScreenProps = NativeStackScreenProps<RootStackParamList, 'Reader'>;

/**
 * Stored-and-synced messages for formats without a native in-app renderer.
 * The file is NEVER lost — only its preview is deferred to a future update.
 */
const PLACEHOLDER_BY_KIND: Record<Exclude<FileKind, 'pdf' | 'code'>, string> = {
  document:
    'Word-processing formats (DOCX, DOC, ODT, PAGES, XFA, OFD…) are stored and synced. In-app editing arrives with a future update.',
  spreadsheet:
    'Spreadsheets (XLSX, XLS, CSV, ODS, NUMBERS) are stored and synced. A read-only grid view is on the roadmap.',
  presentation:
    'Presentations (PPTX, PPT, KEY, ODP) are stored and synced. A slide preview is on the roadmap.',
  ebook:
    'E-book reading (EPUB, MOBI) arrives with a future update — the file is safely stored and synced.',
  design:
    "Design formats (TIFF, SVG, AI, PSD) can't be decoded natively — the file is safely stored and synced.",
  image:
    "This image format can't be decoded natively — the file is safely stored and synced.",
  unknown: 'This format is stored and synced, but has no in-app preview.',
};

const PLACEHOLDER_GLYPHS: Record<Exclude<FileKind, 'pdf' | 'code'>, string> = {
  document: '📝',
  spreadsheet: '📊',
  presentation: '📽️',
  ebook: '📚',
  design: '🎨',
  image: '🖼️',
  unknown: '📎',
};

export default function ReaderScreen({ route, navigation }: ReaderScreenProps) {
  const { fileId } = route.params;
  const insets = useSafeAreaInsets();
  const systemScheme = useColorScheme();

  const themePreference = useSettingsStore(state => state.themePreference);
  const palette = useMemo(
    () => paletteFor(themePreference, systemScheme),
    [themePreference, systemScheme],
  );

  const record = useDocStore(state => state.files.find(file => file.id === fileId));

  // --- reader-local UI state ---------------------------------------------
  const [page, setPage] = useState(1);
  const [numberOfPages, setNumberOfPages] = useState(0);
  const [pdfError, setPdfError] = useState<string | null>(null);
  /** Reading-surface dark mode (the spec's dark toggle). */
  const [nightMode, setNightMode] = useState(palette.isDark);

  // --- preview state, driven by the format strategy -----------------------
  const strategy = useMemo(
    () => (record !== undefined ? previewStrategy(record.name) : null),
    [record],
  );
  const [textPreview, setTextPreview] = useState<TextPreviewResult | null>(null);
  const [textLoading, setTextLoading] = useState(false);
  const [extracted, setExtracted] = useState<ExtractedDocument | null>(null);
  const [extractLoading, setExtractLoading] = useState(false);
  const [quickLookPath, setQuickLookPath] = useState<string | null>(null);
  // --- SheetJS / mammoth states -------------------------------------------
  const [sheet, setSheet] = useState<{
    status: 'loading' | 'ready' | 'failed';
    rows?: string[][];
  }>({ status: 'loading' });
  const [docxHtml, setDocxHtml] = useState<string | null>(null);
  const htmlWidth = useWindowDimensions().width - 40;

  useEffect(() => {
    if (record === undefined || strategy === null || strategy.type !== 'text') {
      setTextPreview(null);
      return;
    }
    let cancelled = false;
    setTextLoading(true);
    void readTextPreview(record.path, record.sizeBytes).then(result => {
      if (!cancelled) {
        setTextPreview(result);
        setTextLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [record, strategy]);

  useEffect(() => {
    if (record === undefined || strategy === null) {
      setSheet({ status: 'loading' });
      setDocxHtml(null);
      setExtracted(null);
      setQuickLookPath(null);
      return;
    }
    let cancelled = false;
    if (strategy.type === 'sheet') {
      setSheet({ status: 'loading' });
      void parseSpreadsheetDetailed(record.path).then(result => {
        if (cancelled) {
          return;
        }
        if (result.ok) {
          setSheet({ status: 'ready', rows: result.rows });
          return;
        }
        // Last resort: the native ZIP-grid extraction (real xlsx/ods).
        void extractDocument(record.path, 200_000).then(native => {
          if (cancelled) {
            return;
          }
          if (native !== null && native.type === 'grid' && native.rows.length > 0) {
            setSheet({ status: 'ready', rows: native.rows });
          } else {
            setSheet({ status: 'failed' });
          }
        });
      });
    } else if (strategy.type === 'docx') {
      setDocxHtml(null);
      void docxToHtml(record.path, record.sizeBytes).then(html => {
        if (!cancelled) {
          setDocxHtml(html);
        }
      });
    } else if (strategy.type === 'doc') {
      setExtracted(null);
      setExtractLoading(true);
      void extractDocument(record.path, 200_000).then(result => {
        if (!cancelled) {
          setExtracted(result);
          setExtractLoading(false);
        }
      });
    } else if (strategy.type === 'quicklook') {
      setExtractLoading(true);
      void extractQuickLookPdfToTemp(record.id, record.path).then(pdfPath => {
        if (cancelled) {
          if (pdfPath !== null) {
            void removeTempFile(pdfPath).catch(() => undefined);
          }
          return;
        }
        setQuickLookPath(pdfPath);
        setExtractLoading(false);
      });
    } else {
      setSheet({ status: 'loading' });
      setDocxHtml(null);
      setExtracted(null);
      setQuickLookPath(null);
    }
    return () => {
      cancelled = true;
    };
  }, [record, strategy]);

  if (record === undefined) {
    return (
      <View style={[styles.root, styles.center, { backgroundColor: palette.background }]}>
        <Text style={[styles.placeholderTitle, { color: palette.text }]}>
          File no longer available
        </Text>
        <BackButton label="Back to Home" palette={palette} onPress={() => navigation.popToTop()} />
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: palette.background }]}>
      {/* -------------------------------------------------------------- */}
      {/* Header                                                          */}
      {/* -------------------------------------------------------------- */}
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
        <Pressable
          onPress={() => navigation.popToTop()}
          style={[styles.backButton, { borderColor: palette.border }]}
          accessibilityRole="button"
          accessibilityLabel="Back to Home"
        >
          <Text style={[styles.backGlyph, { color: palette.text }]}>‹</Text>
        </Pressable>
        <View style={styles.headerTextBlock}>
          <Text style={[styles.title, { color: palette.text }]} numberOfLines={1}>
            {record.name}
          </Text>
          <Text style={[styles.meta, { color: palette.textSecondary }]}>
            {`${formatBytes(record.sizeBytes)} · ${formatDate(record.modifiedAt)}`}
          </Text>
        </View>

        {record.kind === 'pdf' && (
          <Pressable
            onPress={() => setNightMode(value => !value)}
            style={[styles.backButton, { borderColor: palette.border }]}
            accessibilityRole="button"
            accessibilityLabel="Toggle dark reading mode"
          >
            <Text style={styles.headerButtonGlyph}>{nightMode ? '☀️' : '🌙'}</Text>
          </Pressable>
        )}
        <SyncBadge status={record.syncStatus} />
      </View>

      {/* -------------------------------------------------------------- */}
      {/* Content per kind                                                */}
      {/* -------------------------------------------------------------- */}
      {strategy?.type === 'image' ? (
        <Image
          source={{ uri: `file://${record.path}` }}
          style={styles.image}
          resizeMode="contain"
          accessibilityLabel={record.name}
        />
      ) : strategy?.type === 'pdf' && pdfError === null ? (
        <View style={[styles.flex, { backgroundColor: nightMode ? '#101210' : '#DCDDDF' }]}>
          <Pdf
            source={{ uri: record.path }}
            horizontal
            enablePaging
            fitPolicy={2}
            style={styles.pdf}
            onError={error => {
              setPdfError(error?.message ?? 'The PDF could not be opened');
            }}
            onLoadComplete={(count: number) => {
              setNumberOfPages(count);
              setPage(1);
            }}
            onPageChanged={(current: number, count: number) => {
              setPage(current);
              setNumberOfPages(count);
            }}
          />
          {numberOfPages > 0 && (
            <View style={styles.pageIndicator}>
              <Text style={styles.pageIndicatorText}>{`${page} / ${numberOfPages}`}</Text>
            </View>
          )}
        </View>
      ) : strategy?.type === 'pdf' ? (
        // react-native-pdf reported a problem (corrupt/encrypted file…)
        <View style={[styles.center, styles.flex]}>
          <Text style={styles.placeholderGlyph}>📕</Text>
          <Text style={[styles.placeholderTitle, { color: palette.text }]}>{record.name}</Text>
          <Text style={[styles.placeholderBody, { color: palette.textSecondary }]}>{pdfError}</Text>
        </View>
      ) : strategy?.type === 'text' ? (
        // Plain-text family preview: mono font, selectable, dark-mode aware.
        textLoading ? (
          <View style={[styles.center, styles.flex]}>
            <ActivityIndicator size="large" color={palette.accent} />
          </View>
        ) : textPreview === null ? (
          <View style={[styles.center, styles.flex]}>
            <Text style={[styles.placeholderBody, { color: palette.textSecondary }]}>
              This file could not be read for preview — it stays safely stored and synced.
            </Text>
          </View>
        ) : (
          <TextPreviewBody palette={palette} preview={textPreview} />
        )
      ) : strategy?.type === 'doc' ? (
        // ODT/EPUB/OFD: extracted paragraphs laid out like a document page.
        extractLoading ? (
          <View style={[styles.center, styles.flex]}>
            <ActivityIndicator size="large" color={palette.accent} />
          </View>
        ) : extracted?.type === 'doc' && extracted.paragraphs.length > 0 ? (
          <DocPage palette={palette} nightMode={nightMode} paragraphs={extracted.paragraphs} />
        ) : (
          <KindPlaceholder record={record} palette={palette} />
        )
      ) : strategy?.type === 'docx' ? (
        // DOCX: REAL formatted render — mammoth converts to HTML, rendered
        // natively by react-native-render-html (no WebView).
        docxHtml === null ? (
          <View style={[styles.center, styles.flex]}>
            <ActivityIndicator size="large" color={palette.accent} />
          </View>
        ) : (
          <ScrollView
            style={[styles.flex, { backgroundColor: palette.background }]}
            contentContainerStyle={styles.htmlContent}
          >
            <RenderHTML
              contentWidth={htmlWidth}
              source={{ html: docxHtml }}
              baseStyle={{
                color: palette.text,
                backgroundColor: 'transparent',
                fontSize: 15,
                lineHeight: 24,
              }}
            />
            <Text style={[styles.textTruncated, { color: palette.textSecondary }]}>
              Rendered from the original DOCX via mammoth.
            </Text>
          </ScrollView>
        )
      ) : strategy?.type === 'sheet' ? (
        // XLSX/XLS/ODS/CSV: SheetJS rows in a real table grid — with an
        // explicit failure state (never an endless spinner).
        sheet.status === 'loading' ? (
          <View style={[styles.center, styles.flex]}>
            <ActivityIndicator size="large" color={palette.accent} />
          </View>
        ) : sheet.status === 'failed' ? (
          <View style={[styles.center, styles.flex]}>
            <Text style={styles.placeholderGlyph}>📊</Text>
            <Text style={[styles.placeholderTitle, { color: palette.text }]}>
              Couldn't display this spreadsheet
            </Text>
            <Text style={[styles.placeholderBody, { color: palette.textSecondary }]}>
              The file couldn't be parsed as a table. It stays safely stored
              and synced — try opening it in Sheets or Excel.
            </Text>
          </View>
        ) : (
          <GridPreview palette={palette} rows={sheet.rows ?? []} />
        )
      ) : strategy?.type === 'slides' ? (
        // PPTX/ODP: one slide card per page, horizontal deck swiping.
        extractLoading ? (
          <View style={[styles.center, styles.flex]}>
            <ActivityIndicator size="large" color={palette.accent} />
          </View>
        ) : extracted?.type === 'slides' && extracted.slides.length > 0 ? (
          <SlidesView palette={palette} slides={extracted.slides} />
        ) : (
          <KindPlaceholder record={record} palette={palette} />
        )
      ) : strategy?.type === 'quicklook' ? (
        // Pages/Numbers/Keynote: embedded QuickLook PDF, in the PDF view.
        extractLoading ? (
          <View style={[styles.center, styles.flex]}>
            <ActivityIndicator size="large" color={palette.accent} />
          </View>
        ) : quickLookPath !== null ? (
          <View style={[styles.flex, { backgroundColor: nightMode ? '#101210' : '#DCDDDF' }]}>
            <Pdf
              source={{ uri: quickLookPath }}
              horizontal
              enablePaging
              fitPolicy={2}
              style={styles.pdf}
              onError={() => {
                setQuickLookPath(null);
              }}
            />
          </View>
        ) : (
          <KindPlaceholder record={record} palette={palette} />
        )
      ) : (
        // Stored-and-synced placeholder for binary formats we can't render.
        <KindPlaceholder record={record} palette={palette} />
      )}
    </View>
  );
}

/**
 * DOCX/EPUB/OFD — extracted paragraphs laid out like a document page:
 * first paragraph as the heading, the rest as body text.
 */
function DocPage({
  palette,
  nightMode,
  paragraphs,
}: {
  palette: Palette;
  nightMode: boolean;
  paragraphs: string[];
}) {
  return (
    <ScrollView
      style={[styles.flex, { backgroundColor: palette.background }]}
      contentContainerStyle={styles.docPageContent}
    >
      <View style={[styles.docPageSheet, { backgroundColor: nightMode ? '#1B1F27' : '#FFFFFF' }]}>
        {paragraphs.map((paragraph, index) => (
          <Text
            key={index}
            selectable
            style={[
              styles.docParagraph,
              {
                color: palette.text,
                fontSize: index === 0 ? 18 : 14,
                fontWeight: index === 0 ? '700' : '400',
                marginTop: index === 0 ? 0 : 12,
              },
            ]}
          >
            {paragraph}
          </Text>
        ))}
        <Text style={[styles.docPageNote, { color: palette.textSecondary }]}>
          Extracted text — formatting isn't preserved. The original file is
          safely stored and synced.
        </Text>
      </View>
    </ScrollView>
  );
}

/**
 * PPTX/ODP — a horizontal deck: one slide card per page with a large title,
 * paged swiping and a "n / m" indicator, mirroring the PDF reader UX.
 */
function SlidesView({
  palette,
  slides,
}: {
  palette: Palette;
  slides: { title: string; body: string }[];
}) {
  const width = useWindowDimensions().width;
  const [current, setCurrent] = useState(1);

  return (
    <View style={[styles.flex, { backgroundColor: palette.isDark ? '#0B0F19' : '#2A2C33' }]}>
      <ScrollView
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={event => {
          const index = Math.round(event.nativeEvent.contentOffset.x / width);
          setCurrent(Math.min(slides.length, Math.max(1, index + 1)));
        }}
      >
        {slides.map((slide, index) => (
          <View key={index} style={[styles.slidePage, { width }]}>
            <View
              style={[styles.slideCard, { backgroundColor: palette.isDark ? '#1B1F27' : '#FFFFFF' }]}
            >
              <Text
                selectable
                style={[styles.slideTitle, { color: palette.isDark ? '#F3F4F6' : '#111827' }]}
                numberOfLines={3}
              >
                {slide.title !== '' ? slide.title : `Slide ${index + 1}`}
              </Text>
              {slide.body !== '' && (
                <Text
                  selectable
                  style={[styles.slideBody, { color: palette.isDark ? '#D1D5DB' : '#374151' }]}
                  numberOfLines={14}
                >
                  {slide.body}
                </Text>
              )}
            </View>
            <Text style={styles.slideCounter}>{`${index + 1} / ${slides.length}`}</Text>
          </View>
        ))}
      </ScrollView>
      {slides.length > 1 && (
        <View style={styles.pageIndicator}>
          <Text style={styles.pageIndicatorText}>{`${current} / ${slides.length}`}</Text>
        </View>
      )}
    </View>
  );
}

/** Slide cards read better with their own light/dark surface. */

/**
 * XLSX/ODS/CSV — a real table grid: header row, cell borders, horizontal
 * and vertical scrolling, capped at 300 rows × 40 columns with a note.
 */
function GridPreview({ palette, rows }: { palette: Palette; rows: string[][] }) {
  const MAX_ROWS = 300;
  const MAX_COLS = 40;
  const shown = rows.slice(0, MAX_ROWS).map(row => {
    const copy = row.slice(0, MAX_COLS);
    while (copy.length < MAX_COLS) {
      copy.push('');
    }
    return copy;
  });
  const header = shown[0] ?? [];
  const body = shown.slice(1);
  const truncated = rows.length > MAX_ROWS;

  return (
    <View style={[styles.flex, { backgroundColor: palette.background }]}>
      <ScrollView horizontal showsHorizontalScrollIndicator>
        <View>
          <View style={styles.gridRow}>
            {header.map((cell, col) => (
              <View
                key={`h${col}`}
                style={[
                  styles.gridCell,
                  styles.gridHeaderCell,
                  { backgroundColor: palette.isDark ? '#232B3B' : '#EDF0F4', width: 130 },
                ]}
              >
                <Text
                  selectable
                  style={[styles.gridCellText, { color: palette.text, fontWeight: '700' }]}
                  numberOfLines={3}
                >
                  {cell}
                </Text>
              </View>
            ))}
          </View>
          {body.map((row, rowIndex) => (
            <View key={`r${rowIndex}`} style={styles.gridRow}>
              {header.map((_headerCell, col) => (
                <View
                  key={`c${rowIndex}-${col}`}
                  style={[
                    styles.gridCell,
                    {
                      width: 130,
                      backgroundColor:
                        rowIndex % 2 === 0 ? palette.surface : palette.background,
                    },
                  ]}
                >
                  <Text
                    selectable
                    style={[styles.gridCellText, { color: palette.text }]}
                    numberOfLines={2}
                  >
                    {row[col] ?? ''}
                  </Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
      {truncated && (
        <View style={styles.gridNote}>
          <Text style={[styles.textTruncated, { color: palette.textSecondary }]}>
            {`Showing the first ${MAX_ROWS} rows of ${rows.length}.`}
          </Text>
        </View>
      )}
    </View>
  );
}

/** Shared text-preview body (used by plain-text files). */
function TextPreviewBody({
  palette,
  preview,
}: {
  palette: Palette;
  preview: TextPreviewResult;
}) {
  return (
    <ScrollView
      style={[styles.flex, { backgroundColor: palette.background }]}
      contentContainerStyle={styles.textPreviewContent}
    >
      <Text
        selectable
        style={[
          styles.textPreview,
          {
            color: palette.text,
            fontFamily: Platform.select({ android: 'monospace', ios: 'Menlo' }),
          },
        ]}
      >
        {preview.text}
      </Text>
      {preview.truncated && (
        <Text style={[styles.textTruncated, { color: palette.textSecondary }]}>
          Preview truncated — the full file is safely stored and synced.
        </Text>
      )}
    </ScrollView>
  );
}

/**
 * Stored-and-synced placeholder for formats without a native renderer —
 * kind-specific icon + explanation, never an error.
 */
function KindPlaceholder({ record, palette }: { record: FileRecord; palette: Palette }) {
  const key = (record.kind === 'code' ? 'unknown' : record.kind) as Exclude<
    FileKind,
    'pdf' | 'code'
  >;
  return (
    <ScrollView contentContainerStyle={[styles.center, styles.placeholderBlock]} style={styles.flex}>
      <Text style={styles.placeholderGlyph}>{PLACEHOLDER_GLYPHS[key] ?? '📎'}</Text>
      <Text style={[styles.placeholderTitle, { color: palette.text }]}>{record.name}</Text>
      <Text style={[styles.placeholderBody, { color: palette.textSecondary }]}>
        {PLACEHOLDER_BY_KIND[key] ?? PLACEHOLDER_BY_KIND.unknown}
      </Text>
    </ScrollView>
  );
}

function BackButton({
  label,
  palette,
  onPress,
}: {
  label: string;
  palette: Palette;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.backButton,
        {
          marginTop: 16,
          paddingHorizontal: 16,
          paddingVertical: 10,
          height: undefined,
          opacity: pressed ? 0.8 : 1,
        },
      ]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Text style={{ color: palette.accent, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backGlyph: {
    fontSize: 24,
    lineHeight: 28,
  },
  headerButtonGlyph: {
    fontSize: 14,
  },
  headerTextBlock: {
    flex: 1,
    marginRight: 4,
  },
  title: {
    fontSize: 16,
    fontWeight: '600',
  },
  meta: {
    fontSize: 11,
    marginTop: 2,
  },
  image: {
    flex: 1,
    backgroundColor: '#000000',
  },
  pdf: {
    flex: 1,
  },
  pageIndicator: {
    position: 'absolute',
    bottom: 18,
    alignSelf: 'center',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.65)',
  },
  pageIndicatorText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  placeholderBlock: {
    flexGrow: 1,
    padding: 32,
  },
  placeholderGlyph: {
    fontSize: 56,
    marginBottom: 16,
  },
  placeholderTitle: {
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 10,
  },
  placeholderBody: {
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
  },
  textPreviewContent: {
    padding: 16,
    paddingBottom: 32,
  },
  textPreview: {
    fontSize: 13,
    lineHeight: 20,
  },
  textTruncated: {
    fontSize: 12,
    marginTop: 16,
    textAlign: 'center',
  },
  htmlContent: {
    padding: 16,
    paddingBottom: 32,
  },
  docPageContent: {
    padding: 16,
    paddingBottom: 32,
  },
  docPageSheet: {
    borderRadius: 12,
    padding: 20,
  },
  docParagraph: {
    lineHeight: 22,
  },
  docPageNote: {
    fontSize: 12,
    marginTop: 20,
  },
  slidePage: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 24,
  },
  slideCard: {
    width: '100%',
    aspectRatio: 16 / 10,
    borderRadius: 14,
    padding: 22,
    justifyContent: 'center',
  },
  slideTitle: {
    fontSize: 22,
    fontWeight: '700',
    marginBottom: 12,
  },
  slideBody: {
    fontSize: 15,
    lineHeight: 23,
  },
  slideCounter: {
    marginTop: 12,
    fontSize: 12,
    color: '#9CA3AF',
  },
  gridRow: {
    flexDirection: 'row',
  },
  gridCell: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#C9CDD4',
    paddingHorizontal: 8,
    paddingVertical: 8,
    justifyContent: 'center',
  },
  gridHeaderCell: {},
  gridCellText: {
    fontSize: 13,
  },
  gridNote: {
    position: 'absolute',
    bottom: 12,
    alignSelf: 'center',
    backgroundColor: 'rgba(0,0,0,0.6)',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
});
