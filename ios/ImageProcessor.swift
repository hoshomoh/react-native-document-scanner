import Foundation
import UIKit

/**
 The per-page pipeline shared by `scanDocuments` and `processDocuments`:
 filter → encode → write file → (base64) → (OCR) → result.
 */
enum ImageProcessor {

    /** One upright page and where it came from. */
    struct Page {
        let image: UIImage
        let sourceIndex: Int
        let pageIndex: Int
    }

    /**
     Runs the pipeline on one page.
     - Throws: `ScannerError` when the page cannot be written or OCR fails.
     */
    static func process(_ page: Page, options: BaseOptions) async throws -> ScanResult {
        let output = try await WorkQueue.run { try prepareOutput(for: page.image, options: options) }

        let recognition = options.includeText
            ? try await TextRecognizer.recognizeText(from: output.image, config: options.recognition)
            : nil

        let pixels = ImageUtil.pixelSize(of: output.image)
        return ScanResult(
            uri: output.uri,
            mimeType: options.format.mimeType,
            size: output.data.count,
            width: pixels.width,
            height: pixels.height,
            sourceIndex: page.sourceIndex,
            pageIndex: page.pageIndex,
            base64: options.includeBase64 ? output.data.base64EncodedString() : nil,
            text: recognition?.text,
            blocks: recognition?.blocks,
            structure: recognition?.structure,
            metadata: ScanMetadata(
                platform: "ios",
                textVersion: options.recognition.version.rawValue,
                filter: options.filter.rawValue,
                ocrEngine: (recognition?.engine ?? .none).rawValue
            )
        )
    }

    /** The filtered page, its encoded bytes and the file they were written to. */
    private struct PreparedOutput {
        let image: UIImage
        let data: Data
        let uri: String
    }

    /** Blocking: filter, encode once, write. Call on the work queue. */
    private static func prepareOutput(for image: UIImage, options: BaseOptions) throws -> PreparedOutput {
        let filtered = ImageUtil.applyFilter(image, options.filter)
        let data = try ImageUtil.encode(filtered, as: options.format, quality: options.quality)
        let uri = try ImageUtil.write(data, as: options.format)
        return PreparedOutput(image: filtered, data: data, uri: uri)
    }
}
