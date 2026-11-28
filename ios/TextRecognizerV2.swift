import Foundation
import Vision
import UIKit

enum TextRecognizerV2 {

    static func recognize(_ observations: [VNRecognizedTextObservation]) -> (text: String, blocks: [TextBlock]) {

        struct LineCluster {
            var observations: [VNRecognizedTextObservation]
            var unionBoundingBox: CGRect
            var heights: [CGFloat]
            var centerYs: [CGFloat]

            var medianHeight: CGFloat {
                let sorted = heights.sorted()
                if sorted.isEmpty { return 0 }
                let mid = sorted.count / 2
                return sorted.count % 2 == 0
                    ? (sorted[mid - 1] + sorted[mid]) / 2.0
                    : sorted[mid]
            }

            var medianCenterY: CGFloat {
                let sorted = centerYs.sorted()
                if sorted.isEmpty { return 0 }
                let mid = sorted.count / 2
                return sorted.count % 2 == 0
                    ? (sorted[mid - 1] + sorted[mid]) / 2.0
                    : sorted[mid]
            }
        }

        /* Top to bottom: Vision's y grows upwards. */
        let sortedObservations = observations.sorted { $0.boundingBox.midY > $1.boundingBox.midY }
        var clusters: [LineCluster] = []

        for obs in sortedObservations {
            let obsBox = obs.boundingBox
            let obsHeight = obsBox.height
            let obsCenterY = obsBox.midY

            var bestClusterIndex: Int? = nil
            var bestOverlapRatio: CGFloat = 0.0
            var bestCenterDistance: CGFloat = .greatestFiniteMagnitude

            for (index, cluster) in clusters.enumerated() {
                let clusterBox = cluster.unionBoundingBox

                /* Median, not union-box, height: the union grows with every merge. */
                let minH = min(cluster.medianHeight, obsHeight)
                let maxH = max(cluster.medianHeight, obsHeight)
                if (minH / maxH) < OCRConfiguration.heightCompatibilityThreshold { continue }

                /* Median centre, not the union box's, for the same reason. */
                let intersection = clusterBox.intersection(obsBox)
                let overlapHeight = max(0, intersection.height)
                let overlapRatio = overlapHeight / minH

                let centerDistance = abs(cluster.medianCenterY - obsCenterY)
                let typicalLineHeight = max(cluster.medianHeight, obsHeight)

                let isOverlapGood = overlapRatio >= OCRConfiguration.overlapRatioThreshold
                let isCenterClose = centerDistance <= (OCRConfiguration.centerlineDistanceFactor * typicalLineHeight)

                if (isOverlapGood || isCenterClose) {
                    let intersectX = max(0, min(clusterBox.maxX, obsBox.maxX) - max(clusterBox.minX, obsBox.minX))
                    let isStacked = intersectX > 0

                    let growthLimit = isStacked ? OCRConfiguration.stackedGrowthLimit : OCRConfiguration.skewedGrowthLimit

                    let newUnion = clusterBox.union(obsBox)
                    if newUnion.height <= (CGFloat(growthLimit) * typicalLineHeight) {
                        if overlapRatio > bestOverlapRatio {
                            bestOverlapRatio = overlapRatio
                            bestCenterDistance = centerDistance
                            bestClusterIndex = index
                        } else if abs(overlapRatio - bestOverlapRatio) < 0.01 && centerDistance < bestCenterDistance {
                            bestCenterDistance = centerDistance
                            bestClusterIndex = index
                        }
                    }
                }
            }

            if let idx = bestClusterIndex {
                clusters[idx].observations.append(obs)
                clusters[idx].unionBoundingBox = clusters[idx].unionBoundingBox.union(obsBox)
                clusters[idx].heights.append(obsHeight)
                clusters[idx].centerYs.append(obsCenterY)
            } else {
                clusters.append(LineCluster(
                    observations: [obs],
                    unionBoundingBox: obsBox,
                    heights: [obsHeight],
                    centerYs: [obsCenterY]
                ))
            }
        }

        clusters.sort { $0.unionBoundingBox.midY > $1.unionBoundingBox.midY }

        var structuredText = ""
        var clusterBlocks: [TextBlock] = []

        for cluster in clusters {
            let lineObs = cluster.observations.sorted { $0.boundingBox.origin.x < $1.boundingBox.origin.x }
            let medianH = cluster.medianHeight

            var lineString = ""
            var lastXEnd: CGFloat = 0.0
            var confidences: [Double] = []

            for (index, obs) in lineObs.enumerated() {
                guard let candidate = obs.topCandidates(1).first else { continue }
                confidences.append(Double(candidate.confidence))
                let xStart = obs.boundingBox.origin.x

                if index > 0 {
                    let gap = xStart - lastXEnd
                    if gap > (medianH * CGFloat(OCRConfiguration.adaptiveSpacingFactor)) {
                        let spaceWidth = medianH * CGFloat(OCRConfiguration.spaceWidthFactor)
                        let spaces = max(1, Int(gap / spaceWidth))
                        lineString += String(repeating: " ", count: min(spaces, OCRConfiguration.maxSpaces))
                    } else {
                        lineString += " "
                    }
                }

                lineString += candidate.string
                lastXEnd = xStart + obs.boundingBox.width
            }

            structuredText += lineString + "\n"

            let avgConfidence = confidences.isEmpty ? nil : confidences.reduce(0.0, +) / Double(confidences.count)
            clusterBlocks.append(TextBlock(
                text: lineString,
                frame: Frame(visionRect: cluster.unionBoundingBox),
                confidence: avgConfidence
            ))
        }

        return (text: structuredText, blocks: clusterBlocks)
    }
}
