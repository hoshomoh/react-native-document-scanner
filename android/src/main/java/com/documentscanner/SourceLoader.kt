package com.documentscanner

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.util.Base64
import androidx.exifinterface.media.ExifInterface
import java.io.File
import java.io.InputStream
import java.util.UUID
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

/**
 * A validated input to processDocuments. Nothing is decoded until [renderPage]
 * is called, so only one page bitmap needs to be in memory at a time.
 */
sealed class LoadedSource : AutoCloseable {
    abstract val pageCount: Int

    /** Decodes or renders one upright page. The caller owns (and should recycle) the bitmap. */
    abstract fun renderPage(pageIndex: Int): Bitmap

    /** An image file, decoded on demand with its EXIF orientation applied. */
    class Image(private val file: SourceFile, private val width: Int, private val height: Int) : LoadedSource() {
        override val pageCount = 1

        override fun renderPage(pageIndex: Int): Bitmap {
            val options = BitmapFactory.Options().apply { inSampleSize = sampleSizeFor(width, height) }
            val decoded = BitmapFactory.decodeFile(file.file.path, options)
                ?: throw IllegalStateException("Image could not be decoded")
            return applyExifOrientation(decoded, readExifOrientation(file.file))
        }

        override fun close() = file.release()
    }

    /** A PDF opened with [PdfRenderer]; pages are rendered one at a time. */
    class Pdf(private val file: SourceFile, private val renderer: PdfRenderer, maxPages: Int) : LoadedSource() {
        override val pageCount = min(renderer.pageCount, maxPages)

        override fun renderPage(pageIndex: Int): Bitmap =
            renderer.openPage(pageIndex).use { page ->
                val scale = pdfRenderScale(page.width, page.height)
                val bitmap = Bitmap.createBitmap(
                    max(1, (page.width * scale).roundToInt()),
                    max(1, (page.height * scale).roundToInt()),
                    Bitmap.Config.ARGB_8888
                )
                // PDF pages are transparent by default; receipts expect paper-white.
                bitmap.eraseColor(Color.WHITE)
                page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                bitmap
            }

        override fun close() {
            // The renderer owns its file descriptor and closes it.
            try { renderer.close() } finally { file.release() }
        }
    }

    companion object {
        /** Images are downsampled (by powers of two) until they fit this many pixels (~24 MP). */
        const val MAX_IMAGE_PIXELS = 24_000_000L

        /** PDF pages render at 300 dpi (PDF units are 1/72 inch)… */
        const val PDF_RENDER_DPI_SCALE = 300f / 72f

        /** …unless that exceeds this many pixels per page (~16 MP). */
        const val MAX_PDF_PAGE_PIXELS = 16_000_000f

        /** Smallest power-of-two sample size that brings width×height within [MAX_IMAGE_PIXELS]. */
        fun sampleSizeFor(width: Int, height: Int): Int {
            var sampleSize = 1
            while ((width.toLong() / sampleSize) * (height.toLong() / sampleSize) > MAX_IMAGE_PIXELS) sampleSize *= 2
            return sampleSize
        }

        /** Scale from PDF points to pixels: 300 dpi, capped by the per-page pixel budget. */
        fun pdfRenderScale(pageWidthPoints: Int, pageHeightPoints: Int): Float {
            val area = max(1, pageWidthPoints).toFloat() * max(1, pageHeightPoints).toFloat()
            return min(PDF_RENDER_DPI_SCALE, sqrt(MAX_PDF_PAGE_PIXELS / area))
        }

        private fun readExifOrientation(file: File): Int =
            try {
                ExifInterface(file.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
            } catch (e: Exception) {
                Logger.warn("Could not read EXIF orientation; using the image as stored")
                ExifInterface.ORIENTATION_NORMAL
            }

        /** Returns an upright bitmap for all eight EXIF orientations, recycling the original when copied. */
        private fun applyExifOrientation(bitmap: Bitmap, orientation: Int): Bitmap {
            val matrix = Matrix()
            when (orientation) {
                ExifInterface.ORIENTATION_ROTATE_90 -> matrix.postRotate(90f)
                ExifInterface.ORIENTATION_ROTATE_180 -> matrix.postRotate(180f)
                ExifInterface.ORIENTATION_ROTATE_270 -> matrix.postRotate(270f)
                ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.postScale(-1f, 1f)
                ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.postScale(1f, -1f)
                ExifInterface.ORIENTATION_TRANSPOSE -> { matrix.postRotate(90f); matrix.postScale(-1f, 1f) }
                ExifInterface.ORIENTATION_TRANSVERSE -> { matrix.postRotate(270f); matrix.postScale(-1f, 1f) }
                else -> return bitmap
            }
            val upright = Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
            if (upright !== bitmap) bitmap.recycle()
            return upright
        }
    }
}

/** A local file holding a source's bytes; [isTemporary] files are deleted on [release]. */
class SourceFile(val file: File, private val isTemporary: Boolean) {
    fun release() {
        if (isTemporary) file.delete()
    }
}

/**
 * Opens processDocuments sources — `file://` URIs and absolute paths, `content://`
 * and `android.resource://` URIs, base64 data URIs and raw base64 — each either
 * an image or a PDF (detected from its content).
 *
 * Every source is read exactly once: anything that is not already a local file
 * is copied to a private temporary file, and all checks and decoding use that file.
 */
class SourceLoader(private val context: Context) {

    /**
     * Validates one source without decoding it.
     * @throws ScannerException with [ScannerError.InvalidSource] if it cannot be used.
     */
    fun open(source: String?, index: Int, maxPdfPages: Int): LoadedSource {
        if (source == null) throw invalid(index, "Source is not a string")

        val file = try {
            materialize(source, index)
        } catch (e: ScannerException) {
            throw e
        } catch (e: SecurityException) {
            throw invalid(index, "Permission denied")
        } catch (e: Exception) {
            throw invalid(index, "Cannot read the source (${e.javaClass.simpleName})")
        }

        return try {
            if (!file.file.canRead()) throw invalid(index, "File does not exist or cannot be read")
            if (hasPdfHeader(file.file)) openPdf(file, index, maxPdfPages) else openImage(file, index)
        } catch (e: Throwable) {
            file.release()
            throw if (e is ScannerException) e else invalid(index, "Cannot read the source (${e.javaClass.simpleName})")
        }
    }

    /* ------------------------------------------------------------------- */
    /* Reading the source into a local file                                */
    /* ------------------------------------------------------------------- */

    private fun materialize(source: String, index: Int): SourceFile = when {
        source.startsWith("data:") -> copyToTempFile(decodeDataUri(source, index))
        source.startsWith("file://") -> SourceFile(File(Uri.parse(source).path ?: ""), isTemporary = false)
        source.startsWith("/") && File(source).exists() -> SourceFile(File(source), isTemporary = false)
        source.startsWith("content://") || source.startsWith("android.resource://") -> copyToTempFile(openContentStream(source))
        URI_SCHEME.containsMatchIn(source) -> throw invalid(
            index, "Unsupported URI scheme '${source.substringBefore("://")}' (only local sources are read)"
        )
        else -> copyToTempFile(decodeRawBase64(source, index))
    }

    private fun decodeDataUri(source: String, index: Int): InputStream {
        val marker = source.indexOf(";base64,")
        if (marker < 0) throw invalid(index, "Only base64 data URIs are supported")
        return decodeBase64(source.substring(marker + ";base64,".length), index)
    }

    private fun decodeRawBase64(source: String, index: Int): InputStream {
        if (!BASE64.matches(source)) throw invalid(index, "Unsupported source format")
        return decodeBase64(source, index)
    }

    private fun decodeBase64(data: String, index: Int): InputStream =
        try {
            Base64.decode(data, Base64.DEFAULT).inputStream()
        } catch (e: IllegalArgumentException) {
            throw invalid(index, "Unsupported source format")
        }

    private fun openContentStream(source: String): InputStream =
        context.contentResolver.openInputStream(Uri.parse(source))
            ?: throw IllegalStateException("ContentResolver returned no stream")

    /** Copies a stream into a private temp file, deleting the partial file if the copy fails. */
    private fun copyToTempFile(input: InputStream): SourceFile {
        val file = File(context.cacheDir, "docscanner_source_${UUID.randomUUID()}")
        try {
            input.use { stream -> file.outputStream().use { stream.copyTo(it) } }
        } catch (e: Throwable) {
            file.delete()
            throw e
        }
        return SourceFile(file, isTemporary = true)
    }

    /* ------------------------------------------------------------------- */
    /* Validating                                                          */
    /* ------------------------------------------------------------------- */

    /** PDF readers accept the `%PDF` signature anywhere in the first 1024 bytes. */
    private fun hasPdfHeader(file: File): Boolean {
        val head = ByteArray(PDF_HEADER_SEARCH_BYTES)
        val length = file.inputStream().use { it.read(head) }
        if (length < PDF_SIGNATURE.size) return false
        return (0..length - PDF_SIGNATURE.size).any { start ->
            PDF_SIGNATURE.indices.all { head[start + it] == PDF_SIGNATURE[it] }
        }
    }

    private fun openImage(file: SourceFile, index: Int): LoadedSource {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.file.path, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) throw invalid(index, "Not a decodable image or PDF")
        return LoadedSource.Image(file, bounds.outWidth, bounds.outHeight)
    }

    private fun openPdf(file: SourceFile, index: Int, maxPdfPages: Int): LoadedSource {
        val descriptor = ParcelFileDescriptor.open(file.file, ParcelFileDescriptor.MODE_READ_ONLY)
        val renderer = try {
            PdfRenderer(descriptor)
        } catch (e: SecurityException) {
            descriptor.close()
            throw invalid(index, "PDF is password protected")
        } catch (e: Exception) {
            descriptor.close()
            throw invalid(index, "Cannot open PDF")
        }
        if (renderer.pageCount == 0) {
            renderer.close()
            throw invalid(index, "PDF has no pages")
        }
        return LoadedSource.Pdf(file, renderer, maxPdfPages)
    }

    private fun invalid(index: Int, reason: String) = ScannerException(ScannerError.InvalidSource(index, reason))

    private companion object {
        val URI_SCHEME = Regex("^[A-Za-z][A-Za-z0-9+.-]*://")
        val BASE64 = Regex("^[A-Za-z0-9+/=\\s]+$")
        const val PDF_HEADER_SEARCH_BYTES = 1024
        val PDF_SIGNATURE = "%PDF".toByteArray(Charsets.US_ASCII)
    }
}
