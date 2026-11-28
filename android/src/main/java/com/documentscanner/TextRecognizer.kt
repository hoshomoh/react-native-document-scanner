package com.documentscanner

import android.graphics.Bitmap
import com.facebook.react.bridge.WritableMap
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.tasks.await

object TextRecognizer {
    private val client by lazy { TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS) }

    /** Fails rather than reporting an empty page, e.g. while the unbundled model is still downloading. */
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

internal fun normalized(value: Double, dimension: Double): Double = if (dimension > 0) value / dimension else 0.0
