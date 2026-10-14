/**
 * OmniDoc — App entry point.
 *
 * Responsibilities:
 *   1. Prepare the on-device sandbox (idempotent, every cold start).
 *   2. Mount navigation (Home ↔ Reader).
 *   3. Start the OS interception service — the heart of the Phase 2
 *      "default app" workflow: when any app opens a PDF/DOCX/image with
 *      OmniDoc, the file is imported through the Sandbox pipeline and the
 *      user lands on the Reader with zero extra taps. Imports from this
 *      flow are queued as syncStatus:'pending' for the Phase 3 engine.
 *
 * All real behaviour lives in src/core (services), src/store (state) and
 * src/screens (UI).
 */
import React, { useCallback, useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { RenamePromptModal } from './src/components/RenamePromptModal';
import { unlink } from '@dr.pogodin/react-native-fs';
import { configureGoogleAuth } from './src/core/auth/GoogleAuthService';
import {
  startSyncEngine,
  notifyNewPendingFile,
} from './src/core/sync/SyncEngine';
import {
  requestRename,
  completeRename,
  subscribeRenameRequests,
} from './src/core/rename/RenameRequestService';
import { startIncomingIntentListener } from './src/core/interception/IncomingIntentService';
import { ensureSandboxDirectories } from './src/core/files/Sandbox';
import { ensureMissingThumbnails } from './src/core/thumbs/ThumbnailService';
import { navigationRef } from './src/navigation/navigationRef';
import type { RootStackParamList } from './src/navigation/types';
import HomeScreen from './src/screens/HomeScreen';
import ReaderScreen from './src/screens/ReaderScreen';
import { useDocStore } from './src/store/useDocStore';

const Stack = createNativeStackNavigator<RootStackParamList>();

/**
 * Navigates to the Reader as soon as the navigation container exists.
 * On a COLD start (document tapped in another app launches OmniDoc), the
 * import can finish before the navigator has mounted — without this retry,
 * the route would be silently dropped and the user would land on Home.
 */
function openReaderWhenReady(fileId: string): void {
  if (navigationRef.isReady()) {
    navigationRef.navigate('Reader', { fileId });
    return;
  }
  const retryTimer = setInterval(() => {
    if (navigationRef.isReady()) {
      clearInterval(retryTimer);
      navigationRef.navigate('Reader', { fileId });
    }
  }, 200);
  // Safety valve: give up after 10 s (e.g. navigation never mounted).
  setTimeout(() => clearInterval(retryTimer), 10_000);
}

function App() {
  // Host for the "Name this document" prompt — one modal serves BOTH the
  // interception flow and the scanner flow via RenameRequestService.
  const [renameRequest, setRenameRequest] = useState<{
    originalName: string;
  } | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeRenameRequests(request =>
      setRenameRequest(request === null ? null : { originalName: request.originalName }),
    );
    return unsubscribe;
  }, []);

  const handleRenameDecision = useCallback((chosenName: string) => {
    completeRename(chosenName);
  }, []);

  useEffect(() => {
    // Idempotent and cheap. App-private storage virtually never fails, but
    // if it does we surface it immediately instead of letting every later
    // import fail with a confusing error.
    ensureSandboxDirectories().catch(err => {
      console.error('[OmniDoc] Sandbox setup failed', err);
      Alert.alert(
        'Storage problem',
        'OmniDoc could not create its private storage folder, so documents ' +
          'cannot be saved. Please restart the app.',
      );
    });

    // --------------------------------------------------------------
    // Phase 3 — Google auth boot + background sync engine.
    // configureGoogleAuth() flips the auth store to 'not-configured'
    // when the client ID placeholder is still empty; the engine then
    // simply idles (pending files stay queued, nothing crashes).
    // --------------------------------------------------------------
    const googleAuthReady = configureGoogleAuth();
    startSyncEngine();

    // --------------------------------------------------------------
    // List previews — render first-page thumbnails for every PDF record
    // that predates the feature (new imports generate their own). Slightly
    // deferred so first paint is never competed with.
    // --------------------------------------------------------------
    const thumbTimer = setTimeout(() => {
      void ensureMissingThumbnails((recordId, thumbPath) => {
        useDocStore.getState().applyPatch(recordId, { thumbnailPath: thumbPath });
      });
    }, 1_500);

    // --------------------------------------------------------------
    // Phase 2 — OS document interception (cold + warm start).
    // Runs OUTSIDE the component tree, hence the navigationRef.
    // --------------------------------------------------------------
    const unsubscribe = startIncomingIntentListener(async file => {
      // ------------------------------------------------------------
      // Rename-first (product spec): before saving, show the editable
      // filename. Skip keeps the original; editing flips the button to
      // Rename and the file is stored + synced under the chosen name.
      // ------------------------------------------------------------
      const chosenName = await requestRename(file.suggestedName);

      // Import through the exact same verified Sandbox pipeline as every
      // other document; intercepted files are queued for Drive sync. An
      // explicit rename opts out of dedup — the user's naming wins.
      const record = await useDocStore
        .getState()
        .importFile(file.sourcePath, chosenName, 'pending', {
          skipDedup: chosenName !== file.suggestedName,
        });

      if (file.temporary) {
        // The native module copied this into our cache — remove it whether
        // the import succeeded or not (the sandbox copy is authoritative).
        await unlink(file.sourcePath).catch(() => undefined);
      }

      if (record !== null) {
        // Route the user straight to the Reader — zero-wait hand-off
        // (deferred until the navigator is ready on cold starts).
        openReaderWhenReady(record.id);
        // Queue the new file for upload (debounced inside the engine).
        notifyNewPendingFile();
      } else {
        Alert.alert(
          'Import failed',
          useDocStore.getState().lastError ??
            'The file could not be opened by OmniDoc.',
        );
      }
    });
    void googleAuthReady; // (state lives in useAuthStore)
    return () => {
      clearTimeout(thumbTimer);
      unsubscribe();
    };
  }, []);

  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <NavigationContainer ref={navigationRef}>
          <Stack.Navigator
            screenOptions={{ headerShown: false, animation: 'slide_from_right' }}
          >
            <Stack.Screen name="Home" component={HomeScreen} />
            <Stack.Screen name="Reader" component={ReaderScreen} />
          </Stack.Navigator>
        </NavigationContainer>
        {/* Single rename prompt for every import path (intercept + scan). */}
        <RenamePromptModal originalName={renameRequest?.originalName ?? null} onDecide={handleRenameDecision} />
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}

export default App;
