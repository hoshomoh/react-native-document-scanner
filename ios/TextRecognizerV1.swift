import Foundation
import Vision

/**
 Version 1: Raw Output (Standard Vision Behavior)
 */
enum TextRecognizerV1 {
    
    /**
     Performs raw text recognition from Vision observations.
     - Parameter observations: Raw results from VNRecognizeTextRequest.
     - Returns: Concatenated text and structured blocks.
     */
    static func recognize(_ observations: [VNRecognizedTextObservation]) -> (text: String, blocks: [TextBlock]) {
        let blocks = observations.compactMap { observation -> TextBlock? in
            guard let candidate = observation.topCandidates(1).first else { return nil }
            return TextBlock(
                text: candidate.string,
                frame: Frame(visionRect: observation.boundingBox),
                confidence: Double(candidate.confidence)
            )
        }
        /* Reading order: top to bottom (smaller top-left y is higher on the page). */
        let sortedBlocks = blocks.sorted { $0.frame.y < $1.frame.y }
        let text = sortedBlocks.map(\.text).joined(separator: "\n")
        return (text: text, blocks: sortedBlocks)
    }
}
