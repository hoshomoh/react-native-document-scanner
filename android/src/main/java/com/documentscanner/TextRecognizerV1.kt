package com.documentscanner

import android.graphics.Rect
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import com.google.mlkit.vision.text.Text

/**
 * Version 1: Raw Output (Standard ML Kit Behavior)
 */
object TextRecognizerV1 {
    /**
     * Performs raw text recognition using ML Kit's default output.
     * Returns one block per visual line (ML Kit TextLine level) for
     * consistent cross-platform granularity with iOS V1.
     *
     * @param visionText The raw result from ML Kit.
     * @param imagePixelWidth Original image width in pixels.
     * @param imagePixelHeight Original image height in pixels.
     * @return WritableMap with "text" and "blocks".
     */
    fun process(visionText: Text, imagePixelWidth: Double, imagePixelHeight: Double): WritableMap {
        val resultMap = Arguments.createMap()

        // Raw text from ML Kit
        resultMap.putString("text", visionText.text)

        // Line-level blocks — one block per ML Kit TextLine
        val blocksArray = Arguments.createArray()
        for (block in visionText.textBlocks) {
            for (line in block.lines) {
                val blockMap = Arguments.createMap()
                blockMap.putString("text", line.text)

                val frameMap = Arguments.createMap()
                val box = line.boundingBox ?: Rect(0, 0, 0, 0)

                frameMap.putDouble("x", normalized(box.left.toDouble(), imagePixelWidth))
                frameMap.putDouble("y", normalized(box.top.toDouble(), imagePixelHeight))
                frameMap.putDouble("width", normalized(box.width().toDouble(), imagePixelWidth))
                frameMap.putDouble("height", normalized(box.height().toDouble(), imagePixelHeight))

                blockMap.putMap("frame", frameMap)

                // Average confidence from all elements in the line
                if (line.elements.isNotEmpty()) {
                    val avgConfidence = line.elements.map { it.confidence.toDouble() }.average()
                    blockMap.putDouble("confidence", avgConfidence)
                }

                blocksArray.pushMap(blockMap)
            }
        }
        resultMap.putArray("blocks", blocksArray)

        return resultMap
    }

}
