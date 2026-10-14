package com.omnidoc

import android.view.View
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ReactShadowNode
import com.facebook.react.uimanager.ViewManager

/**
 * Registers OmniDoc's hand-written native modules with React Native.
 * Wired manually in MainApplication (in-app packages are not autolinked):
 *
 *   - [IncomingIntentModule] — Phase 2: OS document interception.
 *   - [DriveUploadModule]    — Phase 3: native streaming Drive upload.
 *   - [PdfComposerModule]    — Phase 4: scanned images → one PDF.
 */
class IncomingIntentPackage : ReactPackage {

    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
        listOf(
            IncomingIntentModule(reactContext),
            DriveUploadModule(reactContext),
            PdfComposerModule(reactContext),
        )

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<View, ReactShadowNode<*>>> =
        emptyList()
}
