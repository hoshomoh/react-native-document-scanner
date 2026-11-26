package com.documentscanner

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Paint
import android.net.Uri
import android.util.Base64
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.UUID

/**
 * The per-page pipeline shared by scanDocuments and processDocuments:
 * filter → encode and save → (base64) → (OCR) → result map.
 */
class ImageProcessor(private val context: Context) {

    /**
     * Processes one upright page and returns a map matching the JS `ScanResult`.
     * Does not recycle [page]; the caller owns it.
     *
     * @throws ScannerException with OPERATION_FAILED when OCR fails.
     */
    suspend fun process(page: Bitmap, sourceIndex: Int, pageIndex: Int, options: BaseOptions): WritableMap {
        val filtered = withContext(Dispatchers.Default) { ImageFilters.apply(page, options.filter) }
        try {
            // OCR before saving, so a recognition failure leaves no orphaned output file.
            val recognized = if (options.includeText) TextRecognizer.recognize(filtered, options.textVersion) else null
            val encoded = withContext(Dispatchers.Default) { encode(filtered, options) }
            val file = withContext(Dispatchers.IO) { save(encoded, options) }

            return Arguments.createMap().apply {
                putInt("sourceIndex", sourceIndex)
                putInt("pageIndex", pageIndex)
                putInt("width", filtered.width)
                putInt("height", filtered.height)
                putString("uri", Uri.fromFile(file).toString())
                putString("mimeType", options.mimeType)
                putDouble("size", encoded.size.toDouble())
                if (options.includeBase64) putString("base64", Base64.encodeToString(encoded, Base64.NO_WRAP))
                if (recognized != null) {
                    putString("text", recognized.getString("text"))
                    putArray("blocks", recognized.getArray("blocks"))
                }
                putMap("metadata", metadata(options))
            }
        } finally {
            if (filtered !== page) filtered.recycle()
        }
    }

    /** Compresses the page once; the same bytes back the file, `size` and `base64`. */
    private fun encode(bitmap: Bitmap, options: BaseOptions): ByteArray {
        val format = if (options.format == "png") Bitmap.CompressFormat.PNG else Bitmap.CompressFormat.JPEG
        val quality = (options.quality * 100).toInt().coerceIn(0, 100)
        return ByteArrayOutputStream().use { out ->
            bitmap.compress(format, quality, out)
            out.toByteArray()
        }
    }

    /**
     * Writes the page to the app's cache directory. These files are not deleted by
     * the library: the app owns them (move what it keeps, delete the rest).
     */
    private fun save(encoded: ByteArray, options: BaseOptions): File {
        val file = File(context.cacheDir, "scan_${UUID.randomUUID()}.${options.fileExtension}")
        file.writeBytes(encoded)
        return file
    }

    private fun metadata(options: BaseOptions): WritableMap = Arguments.createMap().apply {
        putString("platform", "android")
        putInt("textVersion", options.textVersion)
        putString("filter", options.filter)
        putString("ocrEngine", if (options.includeText) "MLKit" else "none")
    }
}

/**
 * Image filters. Each returns a new bitmap (or the input for "color") and
 * recycles every intermediate it creates.
 */
object ImageFilters {

    fun apply(src: Bitmap, filter: String): Bitmap = when (filter) {
        "grayscale" -> withColorMatrix(src, grayscaleMatrix())
        "monochrome" -> withColorMatrix(src, monochromeMatrix())
        "denoise" -> withPixels(src) { pixels, w, h -> boxBlur(pixels, w, h) }
        "sharpen" -> withPixels(src) { pixels, w, h -> sharpen(pixels, w, h) }
        "ocrOptimized" -> ocrOptimized(src)
        else -> src
    }

    /**
     * Recommended for OCR: denoise (so sharpening doesn't amplify noise), then
     * sharpen (crisper glyph edges), then high-contrast black & white.
     */
    private fun ocrOptimized(src: Bitmap): Bitmap {
        val cleaned = withPixels(src) { pixels, w, h -> sharpen(boxBlur(pixels, w, h), w, h) }
        val result = withColorMatrix(cleaned, monochromeMatrix())
        cleaned.recycle()
        return result
    }

    /* ---------------------------- colour --------------------------------- */

    private fun withColorMatrix(src: Bitmap, matrix: ColorMatrix): Bitmap {
        val dest = Bitmap.createBitmap(src.width, src.height, Bitmap.Config.ARGB_8888)
        Canvas(dest).drawBitmap(src, 0f, 0f, Paint().apply { colorFilter = ColorMatrixColorFilter(matrix) })
        return dest
    }

    private fun grayscaleMatrix() = ColorMatrix().apply { setSaturation(0f) }

    /** Grayscale with a 1.3× contrast boost around mid-grey, tuned for text. */
    private fun monochromeMatrix(): ColorMatrix {
        val contrast = MONOCHROME_CONTRAST
        val offset = (-.5f * contrast + .5f) * 255f
        return grayscaleMatrix().apply {
            postConcat(ColorMatrix(floatArrayOf(
                contrast, 0f, 0f, 0f, offset,
                0f, contrast, 0f, 0f, offset,
                0f, 0f, contrast, 0f, offset,
                0f, 0f, 0f, 1f, 0f
            )))
        }
    }

    /* ---------------------------- spatial -------------------------------- */

    /** Runs a pixel transform over a copy of the bitmap's ARGB pixels. */
    private inline fun withPixels(src: Bitmap, transform: (IntArray, Int, Int) -> IntArray): Bitmap {
        val w = src.width
        val h = src.height
        val pixels = IntArray(w * h).also { src.getPixels(it, 0, w, 0, 0, w, h) }
        val out = transform(pixels, w, h)
        return Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).apply { setPixels(out, 0, w, 0, 0, w, h) }
    }

    /**
     * 3×3 box blur as two 1-D passes (horizontal then vertical) with integer
     * arithmetic. Edge pixels reuse their nearest neighbour, so borders stay intact.
     */
    private fun boxBlur(src: IntArray, w: Int, h: Int): IntArray {
        val horizontal = IntArray(src.size)
        for (y in 0 until h) {
            val row = y * w
            for (x in 0 until w) {
                horizontal[row + x] = average3(src[row + max0(x - 1)], src[row + x], src[row + minOf(x + 1, w - 1)])
            }
        }
        val out = IntArray(src.size)
        for (y in 0 until h) {
            val up = max0(y - 1) * w
            val row = y * w
            val down = minOf(y + 1, h - 1) * w
            for (x in 0 until w) {
                out[row + x] = average3(horizontal[up + x], horizontal[row + x], horizontal[down + x])
            }
        }
        return out
    }

    /**
     * Sharpen with the 5-tap kernel [0,-1,0; -1,5,-1; 0,-1,0]. The 1-pixel border
     * is copied unchanged (it has no full neighbourhood).
     */
    private fun sharpen(src: IntArray, w: Int, h: Int): IntArray {
        val out = src.copyOf()
        for (y in 1 until h - 1) {
            val row = y * w
            for (x in 1 until w - 1) {
                val i = row + x
                out[i] = sharpenPixel(src[i], src[i - 1], src[i + 1], src[i - w], src[i + w])
            }
        }
        return out
    }

    private fun max0(v: Int) = if (v < 0) 0 else v

    private fun average3(a: Int, b: Int, c: Int): Int {
        val alpha = b ushr 24
        val r = (((a shr 16) and 0xFF) + ((b shr 16) and 0xFF) + ((c shr 16) and 0xFF) + 1) / 3
        val g = (((a shr 8) and 0xFF) + ((b shr 8) and 0xFF) + ((c shr 8) and 0xFF) + 1) / 3
        val bl = ((a and 0xFF) + (b and 0xFF) + (c and 0xFF) + 1) / 3
        return (alpha shl 24) or (r shl 16) or (g shl 8) or bl
    }

    private fun sharpenPixel(center: Int, left: Int, right: Int, up: Int, down: Int): Int {
        fun channel(shift: Int): Int {
            val c = (center shr shift) and 0xFF
            val sum = ((left shr shift) and 0xFF) + ((right shr shift) and 0xFF) +
                ((up shr shift) and 0xFF) + ((down shr shift) and 0xFF)
            return (5 * c - sum).coerceIn(0, 255)
        }
        return (center and 0xFF000000.toInt()) or (channel(16) shl 16) or (channel(8) shl 8) or channel(0)
    }

    /** Contrast multiplier for the monochrome filter. */
    private const val MONOCHROME_CONTRAST = 1.3f
}
