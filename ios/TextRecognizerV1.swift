import Foundation
import Vision

enum TextRecognizerV1 {

    static func recognize(_ observations: [VNRecognizedTextObservation]) -> (text: String, blocks: [TextBlock]) {
        let blocks = observations.compactMap { observation -> TextBlock? in
            guard let candidate = observation.topCandidates(1).first else { return nil }
            return TextBlock(
                text: candidate.string,
                frame: Frame(visionRect: observation.boundingBox),
                confidence: Double(candidate.confidence)
            )
        }
        let sortedBlocks = blocks.sorted { $0.frame.y < $1.frame.y }
        let text = sortedBlocks.map(\.text).joined(separator: "\n")
        return (text: text, blocks: sortedBlocks)
    }
}
