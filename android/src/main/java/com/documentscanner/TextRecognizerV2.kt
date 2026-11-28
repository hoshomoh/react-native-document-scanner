package com.documentscanner

import android.graphics.Rect
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.WritableMap
import com.google.mlkit.vision.text.Text
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

object TextRecognizerV2 {

    private data class TextElement(
        val text: String,
        val left: Double,
        val top: Double,
        val width: Double,
        val height: Double,
        val confidence: Double
    )

    fun process(visionText: Text, imagePixelWidth: Double, imagePixelHeight: Double): WritableMap {
        val resultMap = Arguments.createMap()

        val allElements = mutableListOf<TextElement>()

        for (block in visionText.textBlocks) {
            for (line in block.lines) {
                for (element in line.elements) {
                    val box = element.boundingBox ?: continue
                    allElements.add(TextElement(
                        text = element.text,
                        left = normalized(box.left.toDouble(), imagePixelWidth),
                        top = normalized(box.top.toDouble(), imagePixelHeight),
                        width = normalized(box.width().toDouble(), imagePixelWidth),
                        height = normalized(box.height().toDouble(), imagePixelHeight),
                        confidence = element.confidence.toDouble()
                    ))
                }
            }
        }

        class LineCluster(firstElement: TextElement) {
            val elements = mutableListOf(firstElement)
            val heights = mutableListOf(firstElement.height)
            val centerYs = mutableListOf(firstElement.top + firstElement.height / 2.0)

            var uLeft = firstElement.left
            var uTop = firstElement.top
            var uRight = firstElement.left + firstElement.width
            var uBottom = firstElement.top + firstElement.height

            private var cachedMedianHeight: Double? = null
            private var cachedMedianCenterY: Double? = null

            fun medianHeight(): Double = cachedMedianHeight ?: median(heights).also { cachedMedianHeight = it }

            fun medianCenterY(): Double = cachedMedianCenterY ?: median(centerYs).also { cachedMedianCenterY = it }

            val height: Double get() = uBottom - uTop
            val midY: Double get() = uTop + (height / 2.0)

            fun add(element: TextElement) {
                elements.add(element)
                heights.add(element.height)
                centerYs.add(element.top + element.height / 2.0)
                cachedMedianHeight = null
                cachedMedianCenterY = null

                uLeft = min(uLeft, element.left)
                uTop = min(uTop, element.top)
                uRight = max(uRight, element.left + element.width)
                uBottom = max(uBottom, element.top + element.height)
            }
        }

        val sortedElements = allElements.sortedBy { it.top + (it.height / 2.0) }
        val clusters = mutableListOf<LineCluster>()

        for (element in sortedElements) {
            val elHeight = element.height
            val elMidY = element.top + (elHeight / 2.0)

            var bestClusterIndex: Int? = null
            var bestOverlapRatio = 0.0
            var bestCenterDist = Double.MAX_VALUE

            for ((index, cluster) in clusters.withIndex()) {

                // Medians, not the union box: the union grows with every merged element.
                val clusterMedianH = cluster.medianHeight()
                val minH = min(clusterMedianH, elHeight)
                val maxH = max(clusterMedianH, elHeight)
                // minH / maxH is NaN when both heights are zero.
                if (minH <= 0.0 || (minH / maxH) < OCRConfiguration.HEIGHT_COMPATIBILITY_THRESHOLD) continue

                val intTop = max(cluster.uTop, element.top)
                val intBottom = min(cluster.uBottom, element.top + element.height)
                val intHeight = max(0.0, intBottom - intTop)

                val overlapRatio = intHeight / minH

                val centerDist = abs(cluster.medianCenterY() - elMidY)
                val typicalHeight = max(clusterMedianH, elHeight)

                val isOverlapGood = overlapRatio >= OCRConfiguration.OVERLAP_RATIO_THRESHOLD
                val isCenterClose = centerDist <= (OCRConfiguration.CENTERLINE_DISTANCE_FACTOR * typicalHeight)

                if (isOverlapGood || isCenterClose) {
                    val clusterRight = cluster.uRight
                    val elementRight = element.left + element.width
                    val intersectX = max(0.0, min(clusterRight, elementRight) - max(cluster.uLeft, element.left))
                    val isStacked = intersectX > 0

                    val growthLimit = if (isStacked) OCRConfiguration.STACKED_GROWTH_LIMIT else OCRConfiguration.SKEWED_GROWTH_LIMIT

                    val newTop = min(cluster.uTop, element.top)
                    val newBottom = max(cluster.uBottom, element.top + element.height)
                    val newHeight = newBottom - newTop

                    if (newHeight <= (growthLimit * typicalHeight)) {
                        if (overlapRatio > bestOverlapRatio) {
                            bestOverlapRatio = overlapRatio
                            bestCenterDist = centerDist
                            bestClusterIndex = index
                        } else if (abs(overlapRatio - bestOverlapRatio) < OCRConfiguration.OVERLAP_TIE_TOLERANCE && centerDist < bestCenterDist) {
                            bestCenterDist = centerDist
                            bestClusterIndex = index
                        }
                    }
                }
            }

            if (bestClusterIndex != null) {
                clusters[bestClusterIndex].add(element)
            } else {
                clusters.add(LineCluster(element))
            }
        }

        clusters.sortBy { it.midY }

        val structuredText = StringBuilder()
        val blocksArray = Arguments.createArray()

        for (cluster in clusters) {
            val lineElements = cluster.elements.sortedBy { it.left }
            val medianH = cluster.medianHeight()

            val lineString = StringBuilder()
            var lastXEnd = 0.0

            for ((index, element) in lineElements.withIndex()) {
                val xStart = element.left

                if (index > 0) {
                    val gap = xStart - lastXEnd

                    if (gap > (medianH * OCRConfiguration.ADAPTIVE_SPACING_FACTOR)) {
                        val spaceWidth = medianH * OCRConfiguration.SPACE_WIDTH_FACTOR
                        val spaces = max(1, (gap / spaceWidth).toInt())
                        lineString.append(" ".repeat(min(spaces, OCRConfiguration.MAX_SPACES)))
                    } else {
                        lineString.append(" ")
                    }
                }

                lineString.append(element.text)
                lastXEnd = xStart + element.width
            }

            structuredText.append(lineString).append("\n")

            val blockMap = Arguments.createMap()
            blockMap.putString("text", lineString.toString())

            val frameMap = Arguments.createMap()
            frameMap.putDouble("x", cluster.uLeft)
            frameMap.putDouble("y", cluster.uTop)
            frameMap.putDouble("width", cluster.uRight - cluster.uLeft)
            frameMap.putDouble("height", cluster.uBottom - cluster.uTop)
            blockMap.putMap("frame", frameMap)

            val avgConfidence = cluster.elements.map { it.confidence }.average()
            blockMap.putDouble("confidence", avgConfidence)

            blocksArray.pushMap(blockMap)
        }

        resultMap.putString("text", structuredText.toString())
        resultMap.putArray("blocks", blocksArray)

        return resultMap
    }

}

private fun median(values: List<Double>): Double {
    if (values.isEmpty()) return 0.0
    val sorted = values.sorted()
    val mid = sorted.size / 2
    return if (sorted.size % 2 == 0) (sorted[mid - 1] + sorted[mid]) / 2.0 else sorted[mid]
}
