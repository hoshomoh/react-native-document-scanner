import Foundation
import UIKit

/** Output file format. Raw values match the JS `FormatType` enum. */
enum ImageFormat: String {
    case jpg
    case png

    var mimeType: String { self == .png ? "image/png" : "image/jpeg" }
    var fileExtension: String { rawValue }
}

/** Post-processing filter. Raw values match the JS `FilterType` enum. */
enum ImageFilter: String {
    case color
    case grayscale
    case monochrome
    case denoise
    case sharpen
    case ocrOptimized
}

/** OCR engine version. Raw values match the JS `textVersion` option. */
enum TextVersion: Int {
    /// Raw platform output.
    case raw = 1
    /// Layout-preserving output (RecognizeDocumentsRequest on iOS 26+).
    case layout = 2
}

/**
 Text recognition settings shared by every OCR path.
 Built once from the options dictionary and handed to `TextRecognizer`.
 */
struct RecognitionConfig {
    let version: TextVersion
    /// BCP 47 language identifiers in priority order. Empty = automatic detection.
    let languages: [String]
    /// Words to prefer during recognition (applied by Vision only with language correction).
    let customWords: [String]
    /// Explicit language-correction override. nil = off for V2, on for V1.
    let languageCorrection: Bool?
    /// Whether to extract iOS 26+ document structure.
    let includeStructure: Bool

    /// Language correction to use: the caller's choice, else on for V1 and off for V2
    /// (correction can merge receipt columns and alter numbers).
    var usesLanguageCorrection: Bool { languageCorrection ?? (version == .raw) }
}

/**
 Options shared by `scanDocuments` and `processDocuments`.
 Unknown or out-of-range values fall back to documented defaults.
 */
class BaseOptions {
    let quality: CGFloat
    let format: ImageFormat
    let filter: ImageFilter
    let includeBase64: Bool
    let includeText: Bool
    let recognition: RecognitionConfig

    /**
     - Parameters:
       - dictionary: Raw options from JS.
       - defaultIncludeText: `includeText` default (scan: false, process: true).
     */
    init(from dictionary: [String: Any]?, defaultIncludeText: Bool) {
        let options = OptionReader(dictionary)
        quality = CGFloat(options.double("quality") ?? 1.0).clamped(to: 0.1...1.0)
        format = options.enumValue("format") ?? .jpg
        filter = options.enumValue("filter") ?? .color
        includeBase64 = options.bool("includeBase64") ?? false
        includeText = options.bool("includeText") ?? defaultIncludeText
        recognition = RecognitionConfig(
            version: options.int("textVersion").flatMap(TextVersion.init(rawValue:)) ?? .layout,
            languages: options.strings("recognitionLanguages"),
            customWords: options.strings("customWords"),
            languageCorrection: options.bool("languageCorrection"),
            includeStructure: options.bool("includeStructure") ?? false
        )
    }
}

/** Options for `scanDocuments`. */
final class ScanOptions: BaseOptions {
    /// Pages to keep from the scan, 1–100; nil = all.
    let maxPageCount: Int?

    init(from dictionary: [String: Any]?) {
        let requested = OptionReader(dictionary).int("maxPageCount") ?? 0
        maxPageCount = requested > 0 ? min(requested, 100) : nil
        super.init(from: dictionary, defaultIncludeText: false)
    }
}

/** Options for `processDocuments`. */
final class ProcessOptions: BaseOptions {
    let images: [String]
    /// Pages rendered from each PDF: 1–100, where 0 or absent means all (up to 100).
    let maxPdfPages: Int

    /** Returns nil when `images` is missing or is not an array of strings. */
    init?(from dictionary: [String: Any]?) {
        guard let images = dictionary?["images"] as? [String] else { return nil }
        self.images = images
        let requested = OptionReader(dictionary).int("maxPageCount") ?? 0
        maxPdfPages = requested > 0 ? min(requested, 100) : 100
        super.init(from: dictionary, defaultIncludeText: true)
    }
}

/**
 Typed reads from the options dictionary. Numbers arrive from the TurboModule
 bridge as `NSNumber`.
 */
private struct OptionReader {
    let dictionary: [String: Any]?

    init(_ dictionary: [String: Any]?) { self.dictionary = dictionary }

    func double(_ key: String) -> Double? { (dictionary?[key] as? NSNumber)?.doubleValue }
    func int(_ key: String) -> Int? { (dictionary?[key] as? NSNumber)?.intValue }
    func bool(_ key: String) -> Bool? { dictionary?[key] as? Bool }

    func enumValue<T: RawRepresentable>(_ key: String) -> T? where T.RawValue == String {
        (dictionary?[key] as? String).flatMap(T.init(rawValue:))
    }

    /** Non-empty, trimmed strings from an array option; other elements are ignored. */
    func strings(_ key: String) -> [String] {
        guard let values = dictionary?[key] as? [Any] else { return [] }
        return values.compactMap { $0 as? String }
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
    }
}

private extension Comparable {
    func clamped(to range: ClosedRange<Self>) -> Self { min(max(self, range.lowerBound), range.upperBound) }
}
