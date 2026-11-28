import Foundation
import UIKit

/** Raw values must match JS `FormatType`. */
enum ImageFormat: String {
    case jpg
    case png

    var mimeType: String { self == .png ? "image/png" : "image/jpeg" }
    var fileExtension: String { rawValue }
}

/** Raw values must match JS `FilterType`. */
enum ImageFilter: String {
    case color
    case grayscale
    case monochrome
    case denoise
    case sharpen
    case ocrOptimized
}

/** Raw values must match the JS `textVersion` option. */
enum TextVersion: Int {
    case raw = 1
    case layout = 2
}

struct RecognitionConfig {
    let version: TextVersion
    /// BCP 47, in priority order. Empty = automatic detection.
    let languages: [String]
    /// Ignored by Vision when language correction is off.
    let customWords: [String]
    let languageCorrection: Bool?
    let includeStructure: Bool

    /// Default is documented on the JS `languageCorrection` option.
    var usesLanguageCorrection: Bool { languageCorrection ?? (version == .raw) }
}

class BaseOptions {
    let quality: CGFloat
    let format: ImageFormat
    let filter: ImageFilter
    let includeBase64: Bool
    let includeText: Bool
    let recognition: RecognitionConfig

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

final class ScanOptions: BaseOptions {
    let maxPageCount: Int?

    init(from dictionary: [String: Any]?) {
        let requested = OptionReader(dictionary).int("maxPageCount") ?? 0
        maxPageCount = requested > 0 ? min(requested, 100) : nil
        super.init(from: dictionary, defaultIncludeText: false)
    }
}

final class ProcessOptions: BaseOptions {
    let images: [String]
    let maxPdfPages: Int

    init?(from dictionary: [String: Any]?) {
        guard let images = dictionary?["images"] as? [String] else { return nil }
        self.images = images
        let requested = OptionReader(dictionary).int("maxPageCount") ?? 0
        maxPdfPages = requested > 0 ? min(requested, 100) : 100
        super.init(from: dictionary, defaultIncludeText: true)
    }
}

/** DocumentScanner.mm boxes numbers as `NSNumber`. */
private struct OptionReader {
    let dictionary: [String: Any]?

    init(_ dictionary: [String: Any]?) { self.dictionary = dictionary }

    func double(_ key: String) -> Double? { (dictionary?[key] as? NSNumber)?.doubleValue }
    func int(_ key: String) -> Int? { (dictionary?[key] as? NSNumber)?.intValue }
    func bool(_ key: String) -> Bool? { dictionary?[key] as? Bool }

    func enumValue<T: RawRepresentable>(_ key: String) -> T? where T.RawValue == String {
        (dictionary?[key] as? String).flatMap(T.init(rawValue:))
    }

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
