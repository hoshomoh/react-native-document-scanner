package com.documentscanner

import android.graphics.Rect
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import com.google.mlkit.vision.text.Text

object TextRecognizerV1 {
    /** One block per ML Kit TextLine, to match iOS V1's line-level blocks. */
    fun process(visionText: Text, imagePixelWidth: Double, imagePixelHeight: Double): WritableMap {
        val resultMap = Arguments.createMap()

        resultMap.putString("text", visionText.text)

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
