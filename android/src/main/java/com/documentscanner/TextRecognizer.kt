package com.documentscanner

import android.graphics.Bitmap
import com.facebook.react.bridge.WritableMap
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.tasks.await

/**
 * On-device OCR with ML Kit Text Recognition (Latin script).
 * Delegates layout handling to [TextRecognizerV1] (raw) or [TextRecognizerV2] (line clustering).
 */
object TextRecognizer {
    /** One client for the process lifetime; ML Kit clients are thread-safe. */
    private val client by lazy { TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS) }

    /**
     * Recognizes text in an upright bitmap.
     * @return a map with "text" and "blocks".
     * @throws ScannerException with OPERATION_FAILED if ML Kit fails — e.g. the
     *   unbundled model is still downloading — instead of reporting an empty page.
     */
    suspend fun recognize(bitmap: Bitmap, version: Int): WritableMap {
        val text = try {
            client.process(InputImage.fromBitmap(bitmap, 0)).await()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            throw ScannerException(ScannerError.OperationFailed("Text recognition failed: ${e.message ?: e.javaClass.simpleName}"))
        }

        val width = bitmap.width.toDouble()
        val height = bitmap.height.toDouble()
        return if (version == 1) TextRecognizerV1.process(text, width, height) else TextRecognizerV2.process(text, width, height)
    }
}

/** Pixel value as a fraction of [dimension]; 0 when the dimension is not positive. */
internal fun normalized(value: Double, dimension: Double): Double = if (dimension > 0) value / dimension else 0.0
