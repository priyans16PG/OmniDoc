package com.omnidoc

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * OmniDoc — DriveUploadModule (Phase 3)
 *
 * Native streaming upload for Google Drive's multipart/related endpoint.
 *
 * Why native instead of JS fetch: React Native's Blob explicitly refuses
 * ArrayBuffer parts ("Creating blobs from 'ArrayBuffer' ... not supported"),
 * and JS "binary strings" would be mangled to UTF-8 by the network layer.
 * OkHttp (already bundled with React Native) streams the file from disk
 * straight into the request body — constant memory, works for 100 MB scans.
 *
 * Contract with JS (DriveClient.ts):
 *   uploadMultipart(filePath, metadataJson, mimeType, accessToken, uploadUrl)
 *     → resolves with the Drive file id
 *     → rejects with code AUTH_EXPIRED (401/403) | HTTP_ERROR | NETWORK_FAILED
 */
class DriveUploadModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        const val NAME = "DriveUpload"
    }

    override fun getName(): String = NAME

    /** Single worker thread: uploads are sequential (the engine enforces that too). */
    private val executor = Executors.newSingleThreadExecutor()

    private val client = OkHttpClient.Builder()
        .connectTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(300, TimeUnit.SECONDS)
        .readTimeout(120, TimeUnit.SECONDS)
        .build()

    @ReactMethod
    fun uploadMultipart(
        filePath: String,
        metadataJson: String,
        mimeType: String,
        accessToken: String,
        uploadUrl: String,
        promise: Promise,
    ) {
        executor.execute {
            try {
                val file = File(filePath)
                if (!file.exists()) {
                    promise.reject("READ_FAILED", "Sandbox file disappeared before upload: $filePath")
                    return@execute
                }

                // Explicit boundary so we can echo it in the Content-Type header
                // (Google requires multipart/related, NOT multipart/form-data).
                val boundary = "omnidoc-${System.currentTimeMillis().toString(36)}"
                val metadataBody = metadataJson.toRequestBody(
                    "application/json; charset=UTF-8".toMediaTypeOrNull(),
                )
                val fileBody = file.asRequestBody(
                    (mimeType.ifEmpty { "application/octet-stream" }).toMediaTypeOrNull(),
                )

                // Each part's Content-Type comes from its own RequestBody —
                // passing "Content-Type" in part HEADERS makes OkHttp throw
                // IllegalArgumentException ("Unexpected header: Content-Type").
                val multipartBody = MultipartBody.Builder(boundary)
                    // OkHttp ships no RELATED constant — the media type is set directly.
                    .setType("multipart/related".toMediaType())
                    .addPart(metadataBody)
                    .addPart(fileBody)
                    .build()

                val request = Request.Builder()
                    .url(uploadUrl)
                    // OkHttp derives Content-Type from the body and appends
                    // the boundary — do not set it manually here.
                    .header("Authorization", "Bearer $accessToken")
                    .post(multipartBody)
                    .build()

                client.newCall(request).execute().use { response ->
                    val responseBody = response.body?.string() ?: "{}"
                    when {
                        response.code == 401 || response.code == 403 ->
                            promise.reject("AUTH_EXPIRED", "Drive rejected the token (HTTP ${response.code})")
                        !response.isSuccessful ->
                            promise.reject(
                                "HTTP_ERROR",
                                "Drive upload failed (HTTP ${response.code}): ${responseBody.take(300)}",
                            )
                        else -> {
                            val id = JSONObject(responseBody).optString("id", "")
                            if (id.isEmpty()) {
                                promise.reject("HTTP_ERROR", "Drive response did not include a file id")
                            } else {
                                promise.resolve(id)
                            }
                        }
                    }
                }
            } catch (err: Exception) {
                // Include the exception class + message: "Network error" alone
                // hides whether it was DNS, SSL, a timeout, or a body parse.
                promise.reject(
                    "NETWORK_FAILED",
                    "Network error while contacting Google Drive: " +
                        "${err.javaClass.simpleName}: ${err.message}",
                    err,
                )
            }
        }
    }

    override fun invalidate() {
        executor.shutdown()
        super.invalidate()
    }
}
