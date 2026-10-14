package com.omnidoc

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.util.concurrent.Executors
import java.util.zip.ZipInputStream

/**
 * OmniDoc — PdfComposerModule (Phase 4 + list previews)
 *
 * Two native PDF jobs, both built on platform APIs (no third-party PDF code):
 *
 *  1. composePdf  — scanned page images → ONE multi-page PDF
 *     (android.graphics.pdf.PdfDocument; A4 aspect-fit pages).
 *  2. renderPdfThumbnail — page 1 of a sandbox PDF → JPEG preview for the
 *     Home list (android.graphics.pdf.PdfRenderer).
 *
 * The scanner pipeline compresses images BEFORE composing (70% quality,
 * ≤1200px — see constants.ts), so memory stays bounded (RGB_565 decode).
 *
 * Contracts with JS:
 *   composePdf(imagePaths[], outputPath)                     → resolves "ok"
 *   renderPdfThumbnail(pdfPath, outPath, targetWidth)        → resolves outPath
 *   …both reject with COMPOSE_FAILED / THUMBNAIL_FAILED + reason.
 */
class PdfComposerModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        const val NAME = "PdfComposer"
        /** A4 short/long edge in PDF points (1/72 inch). */
        const val A4_SHORT = 595
        const val A4_LONG = 842
    }

    override fun getName(): String = NAME

    private val executor = Executors.newSingleThreadExecutor()

    @ReactMethod
    fun composePdf(imagePaths: ReadableArray, outputPath: String, promise: Promise) {
        executor.execute {
            var document: PdfDocument? = null
            try {
                document = PdfDocument()
                val count = imagePaths.size()
                if (count == 0) {
                    promise.reject("COMPOSE_FAILED", "No scanned pages were provided")
                    return@execute
                }

                for (index in 0 until count) {
                    val imagePath = imagePaths.getString(index)
                    if (imagePath == null) {
                        promise.reject(
                            "COMPOSE_FAILED",
                            "Missing file path for scanned page ${index + 1}",
                        )
                        return@execute
                    }
                    val bitmap = decodeScaled(imagePath)
                    if (bitmap == null) {
                        promise.reject(
                            "COMPOSE_FAILED",
                            "Could not read scanned page ${index + 1}: $imagePath",
                        )
                        return@execute
                    }

                    // Landscape image → landscape A4, portrait → portrait A4.
                    val landscape = bitmap.width >= bitmap.height
                    val pageWidth = if (landscape) A4_LONG else A4_SHORT
                    val pageHeight = if (landscape) A4_SHORT else A4_LONG

                    val pageInfo = PdfDocument.PageInfo.Builder(pageWidth, pageHeight, index + 1).create()
                    val page = document.startPage(pageInfo)
                    page.canvas.drawColor(android.graphics.Color.WHITE)

                    // Aspect-fit the bitmap inside the page with a small margin.
                    val margin = 12f
                    val scale = minOf(
                        (pageWidth - 2 * margin) / bitmap.width,
                        (pageHeight - 2 * margin) / bitmap.height,
                    )
                    val drawWidth = bitmap.width * scale
                    val drawHeight = bitmap.height * scale
                    val left = (pageWidth - drawWidth) / 2f
                    val top = (pageHeight - drawHeight) / 2f

                    page.canvas.drawBitmap(
                        bitmap,
                        null,
                        android.graphics.RectF(left, top, left + drawWidth, top + drawHeight),
                        null,
                    )
                    document.finishPage(page)
                    bitmap.recycle()
                }

                File(outputPath).parentFile?.mkdirs()
                FileOutputStream(outputPath).use { stream ->
                    document.writeTo(stream)
                }
                promise.resolve("ok")
            } catch (err: Exception) {
                promise.reject("COMPOSE_FAILED", "PDF composition failed: ${err.message}", err)
            } finally {
                document?.close()
            }
        }
    }

    /** Decodes with RGB_565 (scans are opaque photos) to halve peak memory. */
    private fun decodeScaled(rawPath: String): Bitmap? {
        // Callers may pass a file URI ("file:///data/...") — BitmapFactory
        // needs the bare path. content:// URIs are not supported here (the
        // scanner and compressor always hand out file paths).
        val path = if (rawPath.startsWith("file://")) {
            android.net.Uri.parse(rawPath).path ?: rawPath
        } else {
            rawPath
        }
        val options = BitmapFactory.Options().apply { inPreferredConfig = Bitmap.Config.RGB_565 }
        return BitmapFactory.decodeFile(path, options)
    }

    /**
     * Renders page 1 of a sandbox PDF to a JPEG preview (list thumbnails).
     * Page is aspect-scaled to `targetWidth` px; background filled white
     * (PdfRenderer output is transparent otherwise).
     */
    @ReactMethod
    fun renderPdfThumbnail(pdfPath: String, outPath: String, targetWidth: Int, promise: Promise) {
        executor.execute {
            var renderer: PdfRenderer? = null
            var fd: ParcelFileDescriptor? = null
            try {
                val file = File(pdfPath)
                if (!file.exists()) {
                    promise.reject("THUMBNAIL_FAILED", "PDF not found: $pdfPath")
                    return@execute
                }

                fd = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
                renderer = PdfRenderer(fd)
                if (renderer.pageCount < 1) {
                    promise.reject("THUMBNAIL_FAILED", "PDF has no pages")
                    return@execute
                }

                renderer.openPage(0).use { page ->
                    val width = targetWidth.coerceAtLeast(1)
                    val height = Math.max(1, Math.round(page.height * (width.toFloat() / page.width)))
                    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
                    bitmap.eraseColor(android.graphics.Color.WHITE)
                    page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)

                    val out = File(outPath)
                    out.parentFile?.mkdirs()
                    FileOutputStream(out).use { stream ->
                        bitmap.compress(Bitmap.CompressFormat.JPEG, 85, stream)
                    }
                    bitmap.recycle()
                }

                promise.resolve(outPath)
            } catch (err: Exception) {
                promise.reject("THUMBNAIL_FAILED", "Could not render preview: ${err.message}", err)
            } finally {
                try { renderer?.close() } catch (_: Exception) {}
                try { fd?.close() } catch (_: Exception) {}
            }
        }
    }

    /**
     * OmniDoc format expansion — STRUCTURED text extraction from ZIP-based
     * document containers, so every office format renders properly:
     *   docx/epub/ofd → { type: "doc",  paragraphs: [...] }
     *   pptx/odp      → { type: "slides", slides: [{ title, body }] }
     *   xlsx/ods      → { type: "grid",  rows: [[cell, …], …] }
     * (xlsx resolves sharedStrings; pptx slides are ordered by number.)
     */
    @ReactMethod
    fun extractDocument(path: String, maxChars: Int, promise: Promise) {
        executor.execute {
            try {
                val ext = path.substringAfterLast('.', "").lowercase()
                val result: org.json.JSONObject = when (ext) {
                    "docx" -> extractParagraphs(path, { it == "word/document.xml" },
                        Regex("<w:p[\\s>][\\s\\S]*?</w:p>"), "doc")
                    "epub" -> extractParagraphs(path, { it.endsWith(".xhtml") || it.endsWith(".html") },
                        Regex("<p[\\s>][\\s\\S]*?</p>"), "doc")
                    "ofd" -> extractOfd(path)
                    "pptx" -> extractPptxSlides(path)
                    "odp" -> extractOdpSlides(path)
                    "xlsx" -> extractXlsxGrid(path)
                    "ods" -> extractOdsGrid(path)
                    else -> org.json.JSONObject().put("type", "none")
                }
                promise.resolve(result.toString())
            } catch (err: Exception) {
                promise.reject("EXTRACT_FAILED", "Extraction failed: ${err.message}", err)
            }
        }
    }

    private fun paragraphsJson(paragraphs: List<String>, type: String): org.json.JSONObject {
        val capped = paragraphs.take(800).map { it.take(4000) }
        return org.json.JSONObject()
            .put("type", type)
            .put("paragraphs", org.json.JSONArray(capped))
    }

    /** Reads the first ZIP entry whose name matches, as UTF-8 text. */
    private fun readZipEntry(path: String, matcher: (String) -> Boolean): String? {
        ZipInputStream(FileInputStream(File(path))).use { zip ->
            var entry = zip.nextEntry
            while (entry != null) {
                if (!entry.isDirectory && matcher(entry.name)) {
                    return zip.readBytes().decodeToString()
                }
                entry = zip.nextEntry
            }
        }
        return null
    }

    private fun extractParagraphs(
        path: String,
        entryMatcher: (String) -> Boolean,
        paragraphRegex: Regex,
        type: String,
    ): org.json.JSONObject {
        val xml = readZipEntry(path, entryMatcher)
            ?: throw IllegalStateException("Required entry not found in this file")
        val paragraphs = paragraphRegex.findAll(xml)
            .map { stripXmlTags(it.value) }
            .filter { it.isNotEmpty() }
            .toList()
        return paragraphsJson(paragraphs, type)
    }

    private fun extractOfd(path: String): org.json.JSONObject {
        val xml = readZipEntry(path) { it.endsWith("Document.xml") }
            ?: throw IllegalStateException("Document.xml not found")
        val text = stripXmlTags(xml)
        return paragraphsJson(if (text.isEmpty()) emptyList() else listOf(text), "doc")
    }

    private fun extractPptxSlides(path: String): org.json.JSONObject {
        val slideRegex = Regex("ppt/slides/slide(\\d+)\\.xml$")
        val slides = mutableListOf<Pair<Int, org.json.JSONObject>>()
        ZipInputStream(FileInputStream(File(path))).use { zip ->
            var entry = zip.nextEntry
            while (entry != null) {
                val match = slideRegex.find(entry.name)
                if (!entry.isDirectory && match != null) {
                    val xml = zip.readBytes().decodeToString()
                    val paras = Regex("<a:p[\\s>][\\s\\S]*?</a:p>")
                        .findAll(xml)
                        .map { stripXmlTags(it.value) }
                        .filter { it.isNotEmpty() }
                        .toList()
                    val slide = org.json.JSONObject()
                        .put("title", paras.firstOrNull() ?: "")
                        .put("body", paras.drop(1).joinToString("\n").take(4000))
                    slides.add((match.groupValues[1].toIntOrNull() ?: 0) to slide)
                }
                entry = zip.nextEntry
            }
        }
        slides.sortBy { it.first }
        return org.json.JSONObject()
            .put("type", "slides")
            .put("slides", org.json.JSONArray(slides.map { it.second }))
    }

    private fun extractOdpSlides(path: String): org.json.JSONObject {
        val xml = readZipEntry(path) { it == "content.xml" }
            ?: throw IllegalStateException("content.xml not found")
        val slides = org.json.JSONArray()
        Regex("<draw:page[\\s>][\\s\\S]*?</draw:page>")
            .findAll(xml)
            .take(200)
            .forEach { pageMatch ->
                val paras = Regex("<text:p[\\s>][\\s\\S]*?</text:p>")
                    .findAll(pageMatch.value)
                    .map { stripXmlTags(it.value) }
                    .filter { it.isNotEmpty() }
                    .toList()
                slides.put(
                    org.json.JSONObject()
                        .put("title", paras.firstOrNull() ?: "")
                        .put("body", paras.drop(1).joinToString("\n").take(4000)),
                )
            }
        return org.json.JSONObject().put("type", "slides").put("slides", slides)
    }

    private fun extractXlsxGrid(path: String): org.json.JSONObject {
        val sharedRaw = readZipEntry(path) { it == "xl/sharedStrings.xml" }
        val shared: List<String> = if (sharedRaw == null) {
            emptyList()
        } else {
            Regex("<si[\\s>][\\s\\S]*?</si>")
                .findAll(sharedRaw)
                .map { stripXmlTags(it.value) }
                .toList()
        }
        val sheetXml = readZipEntry(path) { it.startsWith("xl/worksheets/") && it.endsWith(".xml") }
            ?: throw IllegalStateException("No worksheet found")
        val rows = org.json.JSONArray()
        Regex("<row[\\s>][\\s\\S]*?</row>")
            .findAll(sheetXml)
            .take(500)
            .forEach { rowMatch ->
                val rowArray = org.json.JSONArray()
                Regex("<c[\\s>][\\s\\S]*?</c>")
                    .findAll(rowMatch.value)
                    .take(40)
                    .forEach { cellMatch ->
                        val cell = cellMatch.value
                        val raw = Regex("<v>([\\s\\S]*?)</v>").find(cell)?.groupValues?.get(1) ?: ""
                        val text = if (cell.contains("t=\"s\"")) {
                            shared.getOrNull(raw.toIntOrNull() ?: -1) ?: ""
                        } else {
                            raw
                        }
                        rowArray.put(text)
                    }
                rows.put(rowArray)
            }
        return org.json.JSONObject().put("type", "grid").put("rows", rows)
    }

    private fun extractOdsGrid(path: String): org.json.JSONObject {
        val xml = readZipEntry(path) { it == "content.xml" }
            ?: throw IllegalStateException("content.xml not found")
        val rows = org.json.JSONArray()
        Regex("<table:table-row[\\s>][\\s\\S]*?</table:table-row>")
            .findAll(xml)
            .take(500)
            .forEach { rowMatch ->
                val rowArray = org.json.JSONArray()
                Regex("<table:table-cell[\\s>][\\s\\S]*?</table:table-cell>")
                    .findAll(rowMatch.value)
                    .take(40)
                    .forEach { cellMatch ->
                        rowArray.put(stripXmlTags(cellMatch.value))
                    }
                rows.put(rowArray)
            }
        return org.json.JSONObject().put("type", "grid").put("rows", rows)
    }

    /** Strips XML tags, decodes the basic entities, collapses whitespace. */
    private fun stripXmlTags(xml: String): String {
        val noTags = xml.replace(Regex("<[^>]*>"), " ")
        return noTags
            .replace(Regex("\\s+"), " ")
            .replace("&amp;", "&")
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&quot;", "\"")
            .replace("&apos;", "'")
            .trim()
    }

    /**
     * Apple Pages/Numbers/Keynote files embed a QuickLook PDF preview of the
     * document. This pulls it out so the Reader can show it with the regular
     * PDF renderer.
     */
    @ReactMethod
    fun extractQuickLookPdf(path: String, outPath: String, promise: Promise) {
        executor.execute {
            try {
                ZipInputStream(FileInputStream(File(path))).use { zip ->
                    var entry = zip.nextEntry
                    while (entry != null) {
                        val name = entry.name
                        if (!entry.isDirectory && name.startsWith("QuickLook/") && name.endsWith(".pdf")) {
                            File(outPath).parentFile?.mkdirs()
                            FileOutputStream(File(outPath)).use { out -> zip.copyTo(out) }
                            promise.resolve(outPath)
                            return@execute
                        }
                        entry = zip.nextEntry
                    }
                }
                promise.reject("EXTRACT_FAILED", "No embedded QuickLook preview found")
            } catch (err: Exception) {
                promise.reject("EXTRACT_FAILED", "Extraction failed: ${err.message}", err)
            }
        }
    }

    /**
     * Draws a "document page" preview from plain text (first title line bold,
     * body wrapped via StaticLayout) — gives EVERY text-readable format a
     * list thumbnail.
     */
    @ReactMethod
    fun renderTextThumbnail(text: String, outPath: String, targetWidth: Int, promise: Promise) {
        executor.execute {
            try {
                val width = targetWidth.coerceAtLeast(1)
                val margin = width * 0.09f
                val textWidth = (width - margin * 2).toInt().coerceAtLeast(1)
                val baseTextSize = width / 22f
                val lineHeight = (baseTextSize * 1.5f).toInt()
                val maxLines = ((width * 1.3f) / lineHeight).toInt().coerceAtLeast(5)
                val height = maxLines * lineHeight + (margin * 2).toInt()

                val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
                val canvas = Canvas(bitmap)
                canvas.drawColor(Color.WHITE)

                val lines = text.lines().filter { it.isNotBlank() }
                var y = margin + baseTextSize

                val titlePaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
                    color = Color.BLACK
                    textSize = baseTextSize * 1.2f
                    typeface = Typeface.DEFAULT_BOLD
                }
                if (lines.isNotEmpty()) {
                    canvas.drawText(lines.first().take(46), margin, y, titlePaint)
                    y += lineHeight
                }

                val body = lines.drop(1).joinToString("\n").ifEmpty { lines.firstOrNull() ?: "" }
                val bodyPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
                    color = Color.DKGRAY
                    textSize = baseTextSize
                }
                val layout = StaticLayout.Builder
                    .obtain(body, 0, body.length, bodyPaint, textWidth)
                    .setMaxLines(maxLines)
                    .setEllipsize(TextUtils.TruncateAt.END)
                    .setLineSpacing(0f, 1.25f)
                    .build()
                canvas.save()
                canvas.translate(margin, y)
                layout.draw(canvas)
                canvas.restore()

                val out = File(outPath)
                out.parentFile?.mkdirs()
                FileOutputStream(out).use { stream ->
                    bitmap.compress(Bitmap.CompressFormat.JPEG, 85, stream)
                }
                bitmap.recycle()
                promise.resolve(outPath)
            } catch (err: Exception) {
                promise.reject("THUMBNAIL_FAILED", "Text preview render failed: ${err.message}", err)
            }
        }
    }

    /**
     * Draws a mini SPREADSHEET GRID preview (header row shaded, grid lines,
     * ellipsized cell text) — the thumbnail for xlsx/ods/csv documents.
     */
    @ReactMethod
    fun renderGridThumbnail(rowsJson: String, outPath: String, targetWidth: Int, promise: Promise) {
        executor.execute {
            try {
                val arr = org.json.JSONArray(rowsJson)
                val width = targetWidth.coerceAtLeast(1)
                val maxCols = 4
                val maxRows = minOf(arr.length(), 7)
                val colCount = if (maxRows > 0) minOf(arr.getJSONArray(0).length(), maxCols) else 0
                if (colCount == 0 || maxRows == 0) {
                    promise.reject("THUMBNAIL_FAILED", "The sheet is empty")
                    return@execute
                }

                val colWidth = width.toFloat() / colCount
                val rowHeight = width / 8f
                val height = (rowHeight * maxRows).toInt().coerceAtLeast(1)

                val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
                val canvas = Canvas(bitmap)
                canvas.drawColor(Color.WHITE)

                val linePaint = Paint().apply { color = Color.rgb(208, 212, 220); strokeWidth = 1f }
                val headerFill = Paint().apply { color = Color.rgb(238, 240, 244) }
                val headerText = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
                    color = Color.BLACK; textSize = rowHeight * 0.4f; typeface = Typeface.DEFAULT_BOLD
                }
                val cellText = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
                    color = Color.DKGRAY; textSize = rowHeight * 0.38f
                }

                if (maxRows > 0) {
                    canvas.drawRect(0f, 0f, width.toFloat(), rowHeight, headerFill)
                }
                for (c in 0..colCount) {
                    val x = c * colWidth
                    canvas.drawLine(x, 0f, x, height.toFloat(), linePaint)
                }
                for (r in 0..maxRows) {
                    val top = r * rowHeight
                    canvas.drawLine(0f, top, width.toFloat(), top, linePaint)
                    val rowArray = arr.optJSONArray(r) ?: continue
                    for (c in 0 until colCount) {
                        val text = rowArray.optString(c)
                        if (text.isEmpty()) continue
                        val paint = if (r == 0) headerText else cellText
                        val ellipsized = TextUtils.ellipsize(
                            text, paint, colWidth - 12, TextUtils.TruncateAt.END
                        ).toString()
                        canvas.drawText(ellipsized, c * colWidth + 6, top + rowHeight * 0.66f, paint)
                    }
                }

                val out = File(outPath)
                out.parentFile?.mkdirs()
                FileOutputStream(out).use { stream ->
                    bitmap.compress(Bitmap.CompressFormat.JPEG, 85, stream)
                }
                bitmap.recycle()
                promise.resolve(outPath)
            } catch (err: Exception) {
                promise.reject("THUMBNAIL_FAILED", "Grid preview failed: ${err.message}", err)
            }
        }
    }

    override fun invalidate() {
        executor.shutdown()
        super.invalidate()
    }
}
