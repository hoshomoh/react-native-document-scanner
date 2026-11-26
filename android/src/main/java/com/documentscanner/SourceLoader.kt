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
import java.io.ByteArrayInputStream
import java.io.File
import java.io.InputStream
import java.util.UUID
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * A validated input to processDocuments. Pages are produced lazily by [renderPage]
 * so a long PDF never has more than one page bitmap in memory at a time.
 */
sealed class LoadedSource : AutoCloseable {
    abstract val pageCount: Int
    abstract fun renderPage(pageIndex: Int): Bitmap

    /** A single (EXIF-corrected) image. */
    class Image(private val bitmap: Bitmap) : LoadedSource() {
        override val pageCount = 1
        override fun renderPage(pageIndex: Int): Bitmap = bitmap
        override fun close() {}
    }

    /** A PDF copied to a private temp file and opened with [PdfRenderer]. */
    class Pdf(
        private val file: File,
        private val descriptor: ParcelFileDescriptor,
        private val renderer: PdfRenderer,
        maxPages: Int
    ) : LoadedSource() {
        override val pageCount = min(renderer.pageCount, maxPages)

        override fun renderPage(pageIndex: Int): Bitmap {
            renderer.openPage(pageIndex).use { page ->
                val scale = min(MAX_SCALE, TARGET_LONG_SIDE / max(page.width, page.height).toFloat())
                val width = max(1, (page.width * scale).roundToInt())
                val height = max(1, (page.height * scale).roundToInt())
                val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
                // PDF pages are transparent by default; receipts expect paper-white.
                bitmap.eraseColor(Color.WHITE)
                page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                return bitmap
            }
        }

        override fun close() {
            renderer.close()
            descriptor.close()
            file.delete()
        }
    }

    companion object {
        /** Longest side, in pixels, of a rendered PDF page (≈ A4 at 300 dpi). Matches iOS. */
        private const val TARGET_LONG_SIDE = 2480f
        private const val MAX_SCALE = 4f
    }
}

/**
 * Opens processDocuments sources: content://, file://, android.resource:// URIs,
 * data: URIs and raw base64 — each either an image or a PDF (detected by content).
 */
class SourceLoader(private val context: Context) {

    companion object {
        /** Long-side cap for decoded images (keeps memory bounded on 48+ MP photos). */
        private const val MAX_IMAGE_SIDE = 4096
    }

    /**
     * Validates and opens one source.
     * @throws ScannerException with [ScannerError.InvalidSource] if it cannot be read.
     */
    fun open(source: String, index: Int, maxPdfPages: Int): LoadedSource {
        try {
            val bytesOrUri = resolve(source, index)
            val header = ByteArray(4)
            val headerLength = openStream(bytesOrUri).use { readFully(it, header) }

            if (headerLength == 4 && isPdf(header)) {
                return openPdf(bytesOrUri, index, maxPdfPages)
            }

            val bitmap = decodeImage(bytesOrUri)
                ?: throw ScannerException(ScannerError.InvalidSource(index, "Not a decodable image or PDF"))
            return LoadedSource.Image(bitmap)
        } catch (e: ScannerException) {
            throw e
        } catch (e: SecurityException) {
            throw ScannerException(ScannerError.InvalidSource(index, "Permission denied: ${e.message}"))
        } catch (e: Exception) {
            throw ScannerException(ScannerError.InvalidSource(index, e.message ?: e.javaClass.simpleName))
        }
    }

    /* ------------------------------------------------------------------- */

    /** Either decoded bytes (data:/base64) or a URI readable through ContentResolver. */
    private sealed class Input {
        class Bytes(val data: ByteArray) : Input()
        class ContentUri(val uri: Uri) : Input()
    }

    private fun resolve(source: String, index: Int): Input {
        if (source.startsWith("data:")) {
            val comma = source.indexOf(',')
            if (comma < 0) throw ScannerException(ScannerError.InvalidSource(index, "Malformed data URI"))
            return Input.Bytes(Base64.decode(source.substring(comma + 1), Base64.DEFAULT))
        }
        if (source.startsWith("/")) {
            return Input.ContentUri(Uri.fromFile(File(source)))
        }
        val uri = Uri.parse(source)
        return when (uri.scheme) {
            "content", "file", "android.resource" -> Input.ContentUri(uri)
            null -> try {
                Input.Bytes(Base64.decode(source, Base64.DEFAULT))
            } catch (e: IllegalArgumentException) {
                throw ScannerException(ScannerError.InvalidSource(index, "Unsupported source format"))
            }
            else -> throw ScannerException(
                ScannerError.InvalidSource(index, "Unsupported URI scheme '${uri.scheme}' (only local sources are read)")
            )
        }
    }

    private fun openStream(input: Input): InputStream = when (input) {
        is Input.Bytes -> ByteArrayInputStream(input.data)
        is Input.ContentUri -> context.contentResolver.openInputStream(input.uri)
            ?: throw IllegalStateException("ContentResolver returned no stream for ${input.uri}")
    }

    /** Decodes an image and applies its EXIF orientation so pixels are upright. */
    private fun decodeImage(input: Input): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        openStream(input).use { BitmapFactory.decodeStream(it, null, bounds) }
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null

        // Downsample very large photos (e.g. 48 MP ≈ 190 MB as ARGB) by powers of two
        // until the long side is at most MAX_IMAGE_SIDE — plenty for OCR, and avoids OOM.
        var sampleSize = 1
        while (max(bounds.outWidth, bounds.outHeight) / sampleSize > MAX_IMAGE_SIDE) sampleSize *= 2
        val decodeOptions = BitmapFactory.Options().apply { inSampleSize = sampleSize }

        val bitmap = openStream(input).use { BitmapFactory.decodeStream(it, null, decodeOptions) } ?: return null
        val orientation = try {
            openStream(input).use {
                ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
            }
        } catch (e: Exception) {
            Logger.warn("Failed to read EXIF for rotation: ${e.message}")
            ExifInterface.ORIENTATION_NORMAL
        }
        return rotate(bitmap, orientation)
    }

    private fun rotate(bitmap: Bitmap, orientation: Int): Bitmap {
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
        return Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
    }

    /**
     * PdfRenderer needs a seekable file descriptor; content:// streams from pickers
     * often are not, so the PDF is first copied to a private temp file.
     */
    private fun openPdf(input: Input, index: Int, maxPdfPages: Int): LoadedSource {
        val file = File(context.cacheDir, "docscanner_${UUID.randomUUID()}.pdf")
        openStream(input).use { inStream -> file.outputStream().use { inStream.copyTo(it) } }

        val descriptor = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
        val renderer = try {
            PdfRenderer(descriptor)
        } catch (e: SecurityException) {
            descriptor.close(); file.delete()
            throw ScannerException(ScannerError.InvalidSource(index, "PDF is password protected"))
        } catch (e: Exception) {
            descriptor.close(); file.delete()
            throw ScannerException(ScannerError.InvalidSource(index, "Cannot open PDF: ${e.message}"))
        }
        if (renderer.pageCount == 0) {
            renderer.close(); descriptor.close(); file.delete()
            throw ScannerException(ScannerError.InvalidSource(index, "PDF has no pages"))
        }
        return LoadedSource.Pdf(file, descriptor, renderer, maxPdfPages)
    }

    private fun readFully(stream: InputStream, buffer: ByteArray): Int {
        var total = 0
        while (total < buffer.size) {
            val read = stream.read(buffer, total, buffer.size - total)
            if (read < 0) break
            total += read
        }
        return total
    }

    /** `%PDF` signature. */
    private fun isPdf(header: ByteArray): Boolean =
        header[0] == 0x25.toByte() && header[1] == 0x50.toByte() &&
            header[2] == 0x44.toByte() && header[3] == 0x46.toByte()
}
