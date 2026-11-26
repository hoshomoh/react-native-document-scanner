import Foundation
import UIKit

/**
 Text recognition settings shared by every OCR path.
 Built once from the options dictionary and handed to `TextRecognizer`.
 */
public struct RecognitionConfig {
    /// OCR engine version: 1 = Raw, 2 = Heuristic / RecognizeDocumentsRequest on iOS 26+.
    public let version: Int
    /// BCP 47 language identifiers in priority order. Empty = automatic detection.
    public let languages: [String]
    /// Words to prefer during recognition (applied by Vision only with language correction).
    public let customWords: [String]
    /// Explicit language-correction override. nil = per-version default.
    public let languageCorrection: Bool?
    /// Whether to extract iOS 26+ document structure.
    public let includeStructure: Bool
}

/**
 Base options shared by both Scan and Process operations.
 Contains configuration for image output and OCR processing.
 */
public class BaseOptions {
    public let quality: CGFloat
    public let format: String
    public let filter: String
    public let includeBase64: Bool
    public let includeText: Bool
    public let textVersion: Int
    public let recognitionLanguages: [String]
    public let customWords: [String]
    public let languageCorrection: Bool?
    public let includeStructure: Bool

    /// Recognition settings derived from these options.
    public var recognition: RecognitionConfig {
        RecognitionConfig(
            version: textVersion,
            languages: recognitionLanguages,
            customWords: customWords,
            languageCorrection: languageCorrection,
            includeStructure: includeStructure
        )
    }

    /// MIME type of the files this configuration writes.
    public var mimeType: String { format == "png" ? "image/png" : "image/jpeg" }

    /**
     Reads an integer option from the bridge dictionary.
     Covers NSNumber, Int, and Double — all three bridging representations that can appear
     depending on whether the call comes through the old bridge or JSI (new arch).
     */
    static func intOption(from dictionary: [String: Any]?, key: String, fallback: Int) -> Int {
        guard let raw = dictionary?[key] else { return fallback }
        if let n = raw as? NSNumber { return n.intValue }
        if let i = raw as? Int { return i }
        if let d = raw as? Double { return Int(d) }
        return fallback
    }

    /** Reads an array of non-empty strings, ignoring any other element types. */
    static func stringArrayOption(from dictionary: [String: Any]?, key: String) -> [String] {
        guard let raw = dictionary?[key] as? [Any] else { return [] }
        return raw.compactMap { $0 as? String }
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
    }

    /**
     Convenience initializer to parse common options from a dictionary.
     - Parameters:
       - dictionary: Raw options dictionary.
       - defaultIncludeText: Default value for includeText (Scan defaults to false, Process to true).
     */
    init(from dictionary: [String: Any]?, defaultIncludeText: Bool) {
        /* Quality: Clamp [0.1, 1.0] */
        let q = (dictionary?["quality"] as? NSNumber).map { CGFloat($0.doubleValue) } ?? 1.0
        self.quality = max(0.1, min(1.0, q))

        /* Format: whitelist [jpg, png] */
        let f = dictionary?["format"] as? String ?? "jpg"
        self.format = (f == "png") ? "png" : "jpg"

        /* Filter: whitelist supported types */
        let filterInput = dictionary?["filter"] as? String ?? "color"
        let validFilters = ["color", "grayscale", "monochrome", "denoise", "sharpen", "ocrOptimized"]
        self.filter = validFilters.contains(filterInput) ? filterInput : "color"

        self.includeBase64 = dictionary?["includeBase64"] as? Bool ?? false
        self.includeText = dictionary?["includeText"] as? Bool ?? defaultIncludeText

        /* Text Version: allow [1, 2]. */
        let rawVersion = BaseOptions.intOption(from: dictionary, key: "textVersion", fallback: 2)
        self.textVersion = (rawVersion == 1) ? 1 : 2

        self.recognitionLanguages = BaseOptions.stringArrayOption(from: dictionary, key: "recognitionLanguages")
        self.customWords = BaseOptions.stringArrayOption(from: dictionary, key: "customWords")
        self.languageCorrection = dictionary?["languageCorrection"] as? Bool
        self.includeStructure = dictionary?["includeStructure"] as? Bool ?? false
    }
}

/**
 Strongly-typed representation of scan options.
 Parses the raw dictionary from React Native and provides defaults.
 */
public class ScanOptions: BaseOptions {
    public let maxPageCount: Int

    /**
     Initializes ScanOptions from a raw dictionary.
     - Parameters:
       - dictionary: The options dictionary from React Native.
       - fallbackPageCount: Default page count if not specified.
     */
    public init(from dictionary: [String: Any]?, fallbackPageCount: Int) {
        /* Max Page Count: Clamp [0, 100]. 0 = unlimited. */
        let rawMax = BaseOptions.intOption(from: dictionary, key: "maxPageCount", fallback: fallbackPageCount)
        self.maxPageCount = max(0, min(100, rawMax))

        super.init(from: dictionary, defaultIncludeText: false)
    }
}

/**
 Strongly-typed representation of process options.
 Parses the raw dictionary from React Native for processDocuments.
 */
public class ProcessOptions: BaseOptions {
    public let images: [String]
    /// Maximum pages rendered from each PDF source, clamped to [1, 100].
    public let maxPdfPages: Int

    /**
     Initializes ProcessOptions from a raw dictionary.
     - Parameter dictionary: The options dictionary from React Native.
     - Returns: nil if 'images' array is missing.
     */
    public init?(from dictionary: [String: Any]?) {
        guard let dict = dictionary,
              let images = dict["images"] as? [String] else {
            return nil
        }
        self.images = images
        let rawMax = BaseOptions.intOption(from: dict, key: "maxPageCount", fallback: 100)
        self.maxPdfPages = max(1, min(100, rawMax))
        super.init(from: dictionary, defaultIncludeText: true)
    }
}
