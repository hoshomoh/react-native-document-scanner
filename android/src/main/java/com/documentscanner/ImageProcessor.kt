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
import java.io.FileOutputStream
import java.util.UUID

/**
 * Utility class for image processing operations.
 * Handles filtering, saving, encoding and running OCR on one page at a time.
 * All operations are executed on a background IO dispatcher.
 */
class ImageProcessor(private val context: Context) {

    /**
     * Main processing pipeline for one upright page bitmap.
     * 1. Applies filters (Grayscale, Monochrome, ...).
     * 2. Saves the result to a cache file in the requested format/quality.
     * 3. Encodes to Base64 (optional).
     * 4. Runs OCR (optional).
     *
     * @param page Upright page bitmap (EXIF already applied / PDF page rendered).
     * @param sourceIndex Index of the source (or scanned page) this page came from.
     * @param pageIndex Page number within the source (PDF page, otherwise 0).
     * @param options Processing options (quality, format, filters, etc.)
     * @return WritableMap matching the JS `ScanResult` shape.
     */
    suspend fun process(page: Bitmap, sourceIndex: Int, pageIndex: Int, options: BaseOptions): WritableMap =
        withContext(Dispatchers.IO) {
            val result = Arguments.createMap()
            result.putInt("sourceIndex", sourceIndex)
            result.putInt("pageIndex", pageIndex)

            // 1. Apply Filters
            val bitmap = if (options.filter != "color") {
                Logger.log("Applying filter: ${options.filter}")
                applyFilter(page, options.filter)
            } else page

            result.putInt("width", bitmap.width)
            result.putInt("height", bitmap.height)

            // 2. Save Processed Image
            val qualityInt = (options.quality * 100).toInt().coerceIn(0, 100)
            val isPng = options.format == "png"
            val compressFormat = if (isPng) Bitmap.CompressFormat.PNG else Bitmap.CompressFormat.JPEG
            val encoded = ByteArrayOutputStream().use { out ->
                bitmap.compress(compressFormat, qualityInt, out)
                out.toByteArray()
            }
            val newFile = File(context.cacheDir, "scan_${UUID.randomUUID()}.${if (isPng) "png" else "jpg"}")
            FileOutputStream(newFile).use { it.write(encoded) }

            result.putString("uri", Uri.fromFile(newFile).toString())
            result.putString("mimeType", options.mimeType)
            result.putDouble("size", encoded.size.toDouble())

            // 3. Base64 Generation
            if (options.includeBase64) {
                result.putString("base64", Base64.encodeToString(encoded, Base64.NO_WRAP))
            }

            // 4. Optical Character Recognition (OCR)
            if (options.includeText) {
                Logger.log("Running OCR on processed image (Version ${options.textVersion})")
                val ocrResult = TextRecognizer.processBitmap(bitmap, options.textVersion)
                result.putString("text", ocrResult.getString("text"))
                if (ocrResult.hasKey("blocks")) {
                    result.putArray("blocks", ocrResult.getArray("blocks"))
                }
            }

            // 5. Metadata
            val metadataMap = Arguments.createMap()
            metadataMap.putString("platform", "android")
            metadataMap.putInt("textVersion", options.textVersion)
            metadataMap.putString("filter", options.filter)
            metadataMap.putString("ocrEngine", if (options.includeText) "MLKit" else "none")
            result.putMap("metadata", metadataMap)

            return@withContext result
        }

    /**
     * Applies color or convolution filters to the bitmap.
     * Supports: "grayscale", "monochrome" (high contrast), "denoise", "sharpen", "ocrOptimized".
     */
    private fun applyFilter(src: Bitmap, filterType: String?): Bitmap {
        return when (filterType) {
            "grayscale" -> applyColorMatrixFilter(src, createGrayscaleMatrix())
            "monochrome" -> applyColorMatrixFilter(src, createMonochromeMatrix())
            "denoise" -> applyConvolutionFilter(src, DENOISE_KERNEL)
            "sharpen" -> applyConvolutionFilter(src, SHARPEN_KERNEL)
            "ocrOptimized" -> applyOcrOptimizedPipeline(src)
            else -> src
        }
    }
    
    /**
     * Full OCR optimization pipeline: denoise → sharpen → monochrome.
     *
     * This is the recommended filter for maximum text recognition accuracy:
     * 1. **Denoise**: Removes noise that would otherwise be amplified by sharpening.
     * 2. **Sharpen**: Enhances edge clarity for better character recognition.
     * 3. **Monochrome**: High-contrast B&W improves OCR engine performance.
     *
     * @param src The source bitmap to process.
     * @return The fully processed bitmap.
     */
    private fun applyOcrOptimizedPipeline(src: Bitmap): Bitmap {
        var result = src
        // Step 1: Denoise
        result = applyConvolutionFilter(result, DENOISE_KERNEL)
        // Step 2: Sharpen
        result = applyConvolutionFilter(result, SHARPEN_KERNEL)
        // Step 3: Monochrome (high contrast B&W)
        result = applyColorMatrixFilter(result, createMonochromeMatrix())
        return result
    }
    
    /**
     * Applies a ColorMatrix filter to the bitmap.
     * Used for color transformations like grayscale and monochrome.
     *
     * @param src The source bitmap to filter.
     * @param matrix The ColorMatrix defining the transformation.
     * @return A new bitmap with the filter applied.
     */
    private fun applyColorMatrixFilter(src: Bitmap, matrix: ColorMatrix): Bitmap {
        val dest = Bitmap.createBitmap(src.width, src.height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(dest)
        val paint = Paint()
        paint.colorFilter = ColorMatrixColorFilter(matrix)
        canvas.drawBitmap(src, 0f, 0f, paint)
        return dest
    }
    
    /**
     * Creates a grayscale ColorMatrix.
     * Desaturates the image while preserving luminance values.
     *
     * @return A ColorMatrix configured for grayscale conversion.
     */
    private fun createGrayscaleMatrix(): ColorMatrix {
        val matrix = ColorMatrix()
        matrix.setSaturation(0f)
        return matrix
    }
    
    /**
     * Creates a high-contrast monochrome ColorMatrix.
     * Combines grayscale desaturation with contrast enhancement.
     * Produces a dramatic black & white effect ideal for document scanning.
     *
     * @return A ColorMatrix configured for monochrome conversion with contrast boost.
     * @note Uses scale=1.3 for contrast enhancement, optimized for text readability.
     */
    private fun createMonochromeMatrix(): ColorMatrix {
        val matrix = ColorMatrix()
        matrix.setSaturation(0f)
        val contrast = ColorMatrix()
        val scale = 1.3f
        val translate = (-.5f * scale + .5f) * 255f
        contrast.set(floatArrayOf(
            scale, 0f, 0f, 0f, translate,
            0f, scale, 0f, 0f, translate,
            0f, 0f, scale, 0f, translate,
            0f, 0f, 0f, 1f, 0f
        ))
        matrix.postConcat(contrast)
        return matrix
    }
    
    /**
     * Applies a 3x3 convolution kernel to the bitmap.
     * Used for spatial filtering effects like blur (denoise) and sharpen.
     *
     * @param src The source bitmap to filter.
     * @param kernel A 9-element float array representing the 3x3 convolution kernel.
     * @return A new bitmap with the convolution applied.
     * @note Edge pixels are not processed to avoid bounds checking complexity.
     */
    private fun applyConvolutionFilter(src: Bitmap, kernel: FloatArray): Bitmap {
        val width = src.width
        val height = src.height
        val pixels = IntArray(width * height)
        val result = IntArray(width * height)
        src.getPixels(pixels, 0, width, 0, 0, width, height)
        
        // 3x3 kernel offsets: top-left to bottom-right
        val offsets = arrayOf(
            intArrayOf(-1, -1), intArrayOf(0, -1), intArrayOf(1, -1),
            intArrayOf(-1, 0), intArrayOf(0, 0), intArrayOf(1, 0),
            intArrayOf(-1, 1), intArrayOf(0, 1), intArrayOf(1, 1)
        )
        
        for (y in 1 until height - 1) {
            for (x in 1 until width - 1) {
                var r = 0f; var g = 0f; var b = 0f
                for (k in 0 until 9) {
                    val px = pixels[(y + offsets[k][1]) * width + (x + offsets[k][0])]
                    r += ((px shr 16) and 0xFF) * kernel[k]
                    g += ((px shr 8) and 0xFF) * kernel[k]
                    b += (px and 0xFF) * kernel[k]
                }
                val a = (pixels[y * width + x] shr 24) and 0xFF
                result[y * width + x] = (a shl 24) or
                    (r.toInt().coerceIn(0, 255) shl 16) or
                    (g.toInt().coerceIn(0, 255) shl 8) or
                    b.toInt().coerceIn(0, 255)
            }
        }
        
        val dest = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        dest.setPixels(result, 0, width, 0, 0, width, height)
        return dest
    }
    
    companion object {
        /**
         * Box blur kernel (3x3) for noise reduction.
         * Averages each pixel with its 8 neighbors, smoothing out noise.
         * Useful for improving OCR accuracy on noisy photographs.
         */
        private val DENOISE_KERNEL = floatArrayOf(
            1/9f, 1/9f, 1/9f,
            1/9f, 1/9f, 1/9f,
            1/9f, 1/9f, 1/9f
        )
        
        /**
         * Sharpen kernel (3x3) for edge enhancement.
         * Emphasizes differences between adjacent pixels.
         * Improves OCR accuracy on blurry or soft-focused text.
         */
        private val SHARPEN_KERNEL = floatArrayOf(
            0f, -1f, 0f,
            -1f, 5f, -1f,
            0f, -1f, 0f
        )
    }
}
