import Foundation
import Vision

@available(iOS 26.0, *)
enum DocumentTextRecognizer {

    static func recognize(_ cgImage: CGImage, config: RecognitionConfig) async throws -> RecognitionOutput {
        let request = try makeRequest(config: config, imageHeight: cgImage.height)

        let observations: [DocumentObservation]
        do {
            observations = try await request.perform(on: cgImage, orientation: .up)
        } catch {
            throw ScannerError.operationFailed("Text recognition failed: \(error.localizedDescription)")
        }

        /* Vision reads a photo of two receipts as one document. */
        guard let document = observations.first?.document else {
            return RecognitionOutput(text: "", blocks: [], structure: nil, engine: .recognizeDocuments)
        }

        let blocks = document.paragraphs.map { paragraph in
            TextBlock(
                text: paragraph.transcript,
                frame: DocumentStructureMapper.frame(of: paragraph.boundingRegion),
                confidence: averageConfidence(of: paragraph.lines)
            )
        }
        let text = blocks.isEmpty ? "" : blocks.map(\.text).joined(separator: "\n") + "\n"
        let structure = config.includeStructure ? DocumentStructureMapper.structure(of: document) : nil
        return RecognitionOutput(text: text, blocks: blocks, structure: structure, engine: .recognizeDocuments)
    }

    private static func makeRequest(config: RecognitionConfig, imageHeight: Int) throws -> RecognizeDocumentsRequest {
        var request = RecognizeDocumentsRequest()
        request.textRecognitionOptions.useLanguageCorrection = config.usesLanguageCorrection
        request.textRecognitionOptions.minimumTextHeightFraction =
            TextRecognizer.minimumTextHeightFraction(imageHeight: imageHeight)

        if !config.languages.isEmpty {
            let supported = request.supportedRecognitionLanguages.map(\.minimalIdentifier)
            request.textRecognitionOptions.recognitionLanguages =
                try RecognitionLanguages.resolve(config.languages, supported: supported)
                    .map { Locale.Language(identifier: $0) }
            request.textRecognitionOptions.automaticallyDetectLanguage = false
        }
        if !config.customWords.isEmpty {
            request.textRecognitionOptions.customWords = config.customWords
        }
        /* All symbologies are detected by default. */
        request.barcodeDetectionOptions.enabled = config.includeStructure
        return request
    }

    private static func averageConfidence(of lines: [RecognizedTextObservation]) -> Double? {
        guard !lines.isEmpty else { return nil }
        return lines.reduce(0.0) { $0 + Double($1.confidence) } / Double(lines.count)
    }
}
