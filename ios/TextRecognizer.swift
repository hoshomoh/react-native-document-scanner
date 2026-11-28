import Foundation
import Vision
import UIKit

/**
 Entry point for on-device OCR with Apple's Vision framework.

 - V2 on iOS 26+: `DocumentTextRecognizer` (RecognizeDocumentsRequest).
 - Otherwise: `VNRecognizeTextRequest`, post-processed by
   `TextRecognizerV1` (raw) or `TextRecognizerV2` (layout clustering).
 */
enum TextRecognizer {

    /**
     Recognises text in an upright image.
     - Throws: `ScannerError.configurationError` for an unsupported language,
       `ScannerError.operationFailed` when Vision fails.
     */
    static func recognizeText(from image: UIImage, config: RecognitionConfig) async throws -> RecognitionOutput {
        guard let cgImage = image.cgImage else {
            throw ScannerError.operationFailed("Text recognition failed: the page has no bitmap")
        }
        if config.version == .layout, #available(iOS 26.0, *) {
            return try await DocumentTextRecognizer.recognize(cgImage, config: config)
        }
        return try await WorkQueue.run { try recognizeWithTextRequest(cgImage, config: config) }
    }

    /** VNRecognizeTextRequest path (V1, and V2 before iOS 26). Blocking: call on the work queue. */
    private static func recognizeWithTextRequest(_ cgImage: CGImage, config: RecognitionConfig) throws -> RecognitionOutput {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = config.usesLanguageCorrection
        request.minimumTextHeight = minimumTextHeightFraction(imageHeight: cgImage.height)

        if config.languages.isEmpty {
            request.automaticallyDetectsLanguage = true
        } else {
            request.recognitionLanguages = try RecognitionLanguages.resolve(
                config.languages,
                supported: try request.supportedRecognitionLanguages()
            )
            request.automaticallyDetectsLanguage = false
        }
        if !config.customWords.isEmpty {
            request.customWords = config.customWords
        }

        do {
            try VNImageRequestHandler(cgImage: cgImage, orientation: .up, options: [:]).perform([request])
        } catch {
            throw ScannerError.operationFailed("Text recognition failed: \(error.localizedDescription)")
        }

        let observations = request.results ?? []
        let result = config.version == .raw
            ? TextRecognizerV1.recognize(observations)
            : TextRecognizerV2.recognize(observations)
        return RecognitionOutput(text: result.text, blocks: result.blocks, structure: nil, engine: .visionTextRequest)
    }

    /**
     Smallest text to keep, as a fraction of image height. Expressed in pixels so
     long receipts (tall images) keep their lines while specks are still dropped.
     */
    static func minimumTextHeightFraction(imageHeight: Int) -> Float {
        guard imageHeight > 0 else { return 0 }
        return Float(min(1, OCRConfiguration.minimumTextHeightPixels / CGFloat(imageHeight)))
    }
}

/**
 Maps the caller's `recognitionLanguages` onto identifiers Vision supports:
 an exact match first (`de-DE`), otherwise the same language (`de` → `de-DE`).
 */
enum RecognitionLanguages {
    static func resolve(_ requested: [String], supported: [String]) throws -> [String] {
        return try requested.map { wanted in
            if let exact = supported.first(where: { $0.caseInsensitiveCompare(wanted) == .orderedSame }) {
                return exact
            }
            if let sameLanguage = supported.first(where: { languageCode($0) == languageCode(wanted) }) {
                return sameLanguage
            }
            throw ScannerError.configurationError(
                "Unsupported recognition language '\(wanted)'. Supported: \(supported.joined(separator: ", "))"
            )
        }
    }

    private static func languageCode(_ identifier: String) -> String? {
        return Locale.Language(identifier: identifier).languageCode?.identifier.lowercased()
    }
}
