package com.omnidoc

import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.File

/**
 * OmniDoc — IncomingIntentModule (Phase 2)
 *
 * Bridges OS-level document opens ("Open with OmniDoc" / default-handler
 * VIEW intents and single-file SEND shares) into the JS layer.
 *
 * Why a custom module instead of react-native-receive-sharing-intent:
 *   1. The default-app flow is an ACTION_VIEW intent — that library only
 *      handles SEND/SEND_MULTIPLE, so the flagship workflow would be missing.
 *   2. RNFS cannot read `content://` URIs (no ContentResolver access), so a
 *      native side is required regardless: this module resolves any received
 *      URI through ContentResolver into a real file inside the app cache,
 *      which the JS Sandbox pipeline then imports like any other file.
 *   3. One small, fully-owned module beats two third-party intent paths.
 *
 * Contract with JS (IncomingIntentService.ts):
 *   - getInitialFile()  → cold-start payload or null
 *   - event "omnidocIncomingIntent" → warm-start payloads (singleTask)
 *   - payload: { path, displayName, mimeType, sizeBytes, temporary }
 *     `temporary=true` means `path` is OUR cache copy (content:// was
 *     resolved) and JS should delete it after importing; `false` means the
 *     path points at the original file (file:// VIEW) — never delete those.
 */
class IncomingIntentModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), ActivityEventListener {

    companion object {
        const val NAME = "IncomingIntent"
        const val EVENT_INCOMING_INTENT = "omnidocIncomingIntent"
        /** Cache folder for resolved content:// payloads (inside cacheDir). */
        const val INCOMING_DIR = "omnidoc-incoming"
    }

    init {
        // Deliver warm-start intents (app already running, launchMode=singleTask).
        reactContext.addActivityEventListener(this)
    }

    override fun getName(): String = NAME

    /** Cold start: the launching intent is still attached to the Activity. */
    @ReactMethod
    fun getInitialFile(promise: Promise) {
        try {
            // getCurrentActivity() lives on ReactContext (not the module base
            // class) in RN 0.87.
            val intent = reactContext.getCurrentActivity()?.intent
            promise.resolve(resolvePayload(intent))
        } catch (err: Exception) {
            promise.reject("INTENT_ERROR", "Could not read the launching intent", err)
        }
    }

    // ------------------------------------------------------------------
    // ActivityEventListener — warm start
    // ------------------------------------------------------------------
    override fun onNewIntent(intent: Intent) {
        val payload = resolvePayload(intent) ?: return
        reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            ?.emit(EVENT_INCOMING_INTENT, payload)
    }

    override fun onActivityResult(activity: android.app.Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        // Not used — OmniDoc does not startActivityForResult for intents.
    }

    // ------------------------------------------------------------------
    // Payload extraction
    // ------------------------------------------------------------------

    /** Returns null for non-document intents (launcher, deep links, ...). */
    private fun resolvePayload(intent: Intent?): WritableMap? {
        if (intent == null) return null
        val extracted: Uri? = when (intent.action) {
            Intent.ACTION_VIEW -> intent.data
            Intent.ACTION_SEND ->
                @Suppress("DEPRECATION")
                intent.getParcelableExtra(Intent.EXTRA_STREAM) as? Uri
            else -> null
        }
        // Non-null local val — no smart-cast needed downstream.
        val uri = extracted ?: return null

        return resolveToCache(uri, intent.type)
    }

    /**
     * Copies the payload URI into `cacheDir/omnidoc-incoming/` through the
     * ContentResolver (works for content:// grants AND file:// paths) and
     * describes the result for JS.
     */
    private fun resolveToCache(uri: Uri, declaredMimeType: String?): WritableMap? {
        val resolver = reactContext.contentResolver
        val displayName = queryDisplayName(uri) ?: fallbackName(uri)

        val incomingDir = File(reactContext.cacheDir, INCOMING_DIR).apply { mkdirs() }
        // Timestamp prefix makes collisions impossible even for same-named files.
        val destination = File(incomingDir, "${System.currentTimeMillis()}-$displayName")

        val input = try {
            resolver.openInputStream(uri)
        } catch (err: Exception) {
            null
        } ?: return null // unreadable/revoked grant — JS shows the error path

        try {
            input.use { stream -> destination.outputStream().use { stream.copyTo(it) } }
        } catch (err: Exception) {
            destination.delete()
            return null
        }

        return Arguments.createMap().apply {
            putString("path", destination.absolutePath)
            putString("displayName", displayName)
            putString("mimeType", declaredMimeType ?: resolver.getType(uri) ?: "")
            putDouble("sizeBytes", destination.length().toDouble())
            // Always true here: JS only ever sees OUR cache copy. The original
            // (Downloads, Gmail cache, ...) is never touched.
            putBoolean("temporary", true)
        }
    }

    /** Real display name from OpenableColumns, when the provider offers one. */
    private fun queryDisplayName(uri: Uri): String? {
        if (uri.scheme == "file") {
            return uri.lastPathSegment
        }
        return try {
            reactContext.contentResolver
                .query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)
                ?.use { cursor ->
                    val index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (cursor.moveToFirst() && index >= 0) cursor.getString(index) else null
                }
        } catch (err: Exception) {
            null
        }
    }

    /** Last-resort name so the import pipeline always has something usable. */
    private fun fallbackName(uri: Uri): String {
        val segment = uri.lastPathSegment?.substringAfterLast('/') ?: "document"
        return "document-${System.currentTimeMillis()}-$segment"
    }
}
