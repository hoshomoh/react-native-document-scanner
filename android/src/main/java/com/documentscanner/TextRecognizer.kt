package com.documentscanner

import android.graphics.Bitmap
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import kotlinx.coroutines.tasks.await

/**
 * Utility class for performing Optical Character Recognition (OCR) using ML Kit.
 * Extracts text and bounding boxes from images. Runs fully on the device.
 *
 * Acts as a Facade delegating to versioned implementations:
 * - TextRecognizerV1 (Raw)
 * - TextRecognizerV2 (Heuristic)
 */
class TextRecognizer {
    companion object {
        /** One client for the process lifetime; ML Kit clients are thread-safe. */
        private val recognizer by lazy { TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS) }

        /**
         * Processes an upright bitmap and extracts text blocks based on the requested version.
         *
         * @param bitmap Upright page bitmap
         * @param version OCR engine version (1 = Raw ML Kit, 2 = Layout Heuristics)
         * @return WritableMap containing "text" and "blocks"
         */
        suspend fun processBitmap(bitmap: Bitmap, version: Int): WritableMap {
            try {
                val image = InputImage.fromBitmap(bitmap, 0)
                val visionText = recognizer.process(image).await()

                return if (version == 1) {
                    TextRecognizerV1.process(visionText, bitmap.width.toDouble(), bitmap.height.toDouble())
                } else {
                    TextRecognizerV2.process(visionText, bitmap.width.toDouble(), bitmap.height.toDouble())
                }
            } catch (e: Exception) {
                Logger.error("OCR processing failed: ${e.message}", e)
                val emptyMap = Arguments.createMap()
                emptyMap.putString("text", "")
                emptyMap.putArray("blocks", Arguments.createArray())
                return emptyMap
            }
        }
    }
}
