import Foundation
import UIKit

/**
 Centralized image processing pipeline.
 Shared by scanDocuments and processDocuments to avoid code duplication.
 */
public class ImageProcessor {

    /** One page waiting to be processed, with where it came from. */
    public struct Page {
        let image: UIImage
        let sourceIndex: Int
        let pageIndex: Int
    }

    /**
     Processes a single page through the full pipeline.
     - Parameters:
       - page: The upright page image and its origin.
       - options: Processing configuration (BaseOptions).
     - Returns: A ScanResult containing the processed data.
     */
    public static func process(_ page: Page, options: BaseOptions) async -> ScanResult {
        /* 1. Apply Filter */
        let filteredImage = ImageUtil.applyFilter(page.image, filterType: options.filter) ?? page.image

        /* 2. Save to File */
        var uri: String?
        var size: Int?
        do {
            let saved = try ImageUtil.saveImage(filteredImage, quality: options.quality, format: options.format)
            uri = saved.uri
            size = saved.size
        } catch {
            Logger.error("Error saving image: \(error.localizedDescription)")
        }

        /* 3. Generate Base64 (if requested) */
        var base64: String?
        if options.includeBase64 {
            base64 = ImageUtil.base64(from: filteredImage, format: options.format, quality: options.quality)
        }

        /* 4. Perform OCR (if requested) — awaited to keep heavy work off the UI thread */
        var recognition: RecognitionOutput?
        if options.includeText {
            recognition = await TextRecognizer.recognizeText(from: filteredImage, config: options.recognition)
        }

        /* 5. Build Metadata */
        let ocrEngine = options.includeText ? TextRecognizer.engineName(for: options.textVersion) : "none"
        let metadata = ScanMetadata(
            platform: "ios",
            textVersion: options.textVersion,
            filter: options.filter,
            ocrEngine: ocrEngine
        )

        /* 6. Build Result */
        let pixels = ImageUtil.pixelSize(of: filteredImage)
        return ScanResult(
            uri: uri,
            mimeType: uri == nil ? nil : options.mimeType,
            size: size,
            width: pixels.width,
            height: pixels.height,
            sourceIndex: page.sourceIndex,
            pageIndex: page.pageIndex,
            base64: base64,
            text: options.includeText ? (recognition?.text ?? "") : nil,
            blocks: options.includeText ? (recognition?.blocks ?? []) : nil,
            structure: recognition?.structure,
            metadata: metadata
        )
    }

    /**
     Processes pages sequentially (keeps peak memory to one page at a time).
     - Parameters:
       - pages: Pages in output order.
       - options: Processing configuration.
     - Returns: Array of ScanResult, same order as `pages`.
     */
    public static func processAll(_ pages: [Page], options: BaseOptions) async -> [ScanResult] {
        var results: [ScanResult] = []
        for page in pages {
            results.append(await process(page, options: options))
        }
        return results
    }
}
