import Foundation
import ImageIO
import UIKit

/**
 A `processDocuments` source that has been read and validated. Pages are
 rendered one at a time with `renderPage(at:)`, so a long PDF never holds more
 than one page bitmap in memory.
 */
enum LoadedSource {
    case image(CGImageSource, pixelWidth: Int, pixelHeight: Int)
    case pdf(CGPDFDocument, pageCount: Int)

    var pageCount: Int {
        switch self {
        case .image: return 1
        case .pdf(_, let pageCount): return pageCount
        }
    }

    /**
     Renders page `index` (0-based) as an upright image.
     Returns nil for a PDF page that is missing or has no area.
     */
    func renderPage(at index: Int) -> UIImage? {
        switch self {
        case let .image(source, width, height):
            return SourceLoader.decodeUpright(source, pixelWidth: width, pixelHeight: height)
        case let .pdf(document, _):
            guard let page = document.page(at: index + 1) else { return nil }
            return SourceLoader.render(page)
        }
    }
}

/**
 Reads `processDocuments` sources: file URIs and paths, data URIs and raw
 base64 — each either an image or a PDF, told apart by content.
 Only local data is ever read.
 */
enum SourceLoader {
    /// Larger photos are downsampled to this many pixels (48 MP → 24 MP): plenty for OCR, bounded memory.
    static let maxImagePixels: CGFloat = 24_000_000
    /// PDF pages render at print resolution...
    static let pdfDotsPerInch: CGFloat = 300
    /// ...unless the page is so large that the bitmap would exceed this many pixels.
    static let maxPdfPagePixels: CGFloat = 16_000_000
    /// The PDF signature may follow a few bytes of junk; readers accept it within the first 1 KB.
    private static let pdfHeaderSearchLength = 1024
    private static let pointsPerInch: CGFloat = 72

    /**
     Reads and validates one source without decoding its pixels.
     - Throws: `ScannerError.invalidSource` naming `index` when it cannot be used.
     */
    static func open(_ source: String, index: Int, maxPdfPages: Int) throws -> LoadedSource {
        let data = try readData(from: source, index: index)
        if containsPDFHeader(data) {
            return try openPDF(data, index: index, maxPages: maxPdfPages)
        }
        return try openImage(data, index: index)
    }

    /* ----------------------------------------------------------------------- */
    /* Reading                                                                 */
    /* ----------------------------------------------------------------------- */

    private static func readData(from source: String, index: Int) throws -> Data {
        func invalid(_ reason: String) -> ScannerError { .invalidSource(index: index, reason: reason) }

        if source.hasPrefix("data:") {
            return try decodeDataURI(source, invalid: invalid)
        }
        if source.hasPrefix("file://") {
            guard let url = URL(string: source), url.isFileURL else { throw invalid("Malformed file URI") }
            return try readFile(at: url, invalid: invalid)
        }
        if source.hasPrefix("/") && FileManager.default.fileExists(atPath: source) {
            return try readFile(at: URL(fileURLWithPath: source), invalid: invalid)
        }
        if source.hasPrefix("ph://") || source.hasPrefix("assets-library://") {
            throw invalid("Photos library identifiers (ph://) are not supported. Pass the file:// URI your image picker returns.")
        }
        if let scheme = uriScheme(of: source) {
            throw invalid("Unsupported URI scheme '\(scheme)' (only local sources are read)")
        }
        /* Raw base64 before "file not found": base64 of a JPEG starts with "/9j/". */
        if let data = decodeRawBase64(source) {
            return data
        }
        throw invalid(source.hasPrefix("/") ? "File not found" : "Unsupported source format")
    }

    private static func readFile(at url: URL, invalid: (String) -> ScannerError) throws -> Data {
        do {
            return try Data(contentsOf: url, options: .mappedIfSafe)
        } catch {
            throw invalid("Cannot read file")
        }
    }

    /** Decodes `data:<type>;base64,<payload>`; other data URI encodings are rejected. */
    private static func decodeDataURI(_ source: String, invalid: (String) -> ScannerError) throws -> Data {
        guard let comma = source.firstIndex(of: ","),
              source[..<comma].hasSuffix(";base64") else {
            throw invalid("Only base64 data URIs are supported")
        }
        let payload = source[source.index(after: comma)...]
        guard let data = Data(base64Encoded: String(payload), options: .ignoreUnknownCharacters),
              !data.isEmpty else {
            throw invalid("Malformed data URI")
        }
        return data
    }

    /** Decodes a string that is plain base64 (letters, digits, `+`, `/`, `=`, whitespace). */
    private static func decodeRawBase64(_ source: String) -> Data? {
        guard source.range(of: #"^[A-Za-z0-9+/=\s]+$"#, options: .regularExpression) != nil else { return nil }
        let compact = source.filter { !$0.isWhitespace }
        guard let data = Data(base64Encoded: compact), !data.isEmpty else { return nil }
        return data
    }

    /** The scheme of a `scheme://…` string, or nil. */
    private static func uriScheme(of source: String) -> String? {
        guard let range = source.range(of: #"^[A-Za-z][A-Za-z0-9+.\-]*(?=://)"#, options: .regularExpression) else {
            return nil
        }
        return String(source[range])
    }

    static func containsPDFHeader(_ data: Data) -> Bool {
        return data.prefix(pdfHeaderSearchLength).range(of: Data("%PDF".utf8)) != nil
    }

    /* ----------------------------------------------------------------------- */
    /* Images                                                                  */
    /* ----------------------------------------------------------------------- */

    private static func openImage(_ data: Data, index: Int) throws -> LoadedSource {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              CGImageSourceGetCount(source) > 0,
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = properties[kCGImagePropertyPixelWidth] as? Int,
              let height = properties[kCGImagePropertyPixelHeight] as? Int,
              width > 0, height > 0 else {
            throw ScannerError.invalidSource(index: index, reason: "Not a decodable image or PDF")
        }
        return .image(source, pixelWidth: width, pixelHeight: height)
    }

    /**
     Decodes an image with its EXIF orientation applied (so pixels are upright,
     including mirrored orientations) and downsampled to `maxImagePixels`.
     */
    static func decodeUpright(_ source: CGImageSource, pixelWidth: Int, pixelHeight: Int) -> UIImage? {
        let pixels = CGFloat(pixelWidth) * CGFloat(pixelHeight)
        let scale = min(1, (maxImagePixels / pixels).squareRoot())
        let longSide = (CGFloat(max(pixelWidth, pixelHeight)) * scale).rounded()

        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: Int(longSide),
            kCGImageSourceShouldCacheImmediately: true,
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
        return UIImage(cgImage: image)
    }

    /* ----------------------------------------------------------------------- */
    /* PDFs                                                                    */
    /* ----------------------------------------------------------------------- */

    private static func openPDF(_ data: Data, index: Int, maxPages: Int) throws -> LoadedSource {
        guard let provider = CGDataProvider(data: data as CFData),
              let document = CGPDFDocument(provider) else {
            throw ScannerError.invalidSource(index: index, reason: "Cannot open PDF")
        }
        if document.isEncrypted && !document.isUnlocked && !document.unlockWithPassword("") {
            throw ScannerError.invalidSource(index: index, reason: "PDF is password protected")
        }
        guard document.numberOfPages > 0 else {
            throw ScannerError.invalidSource(index: index, reason: "PDF has no pages")
        }
        return .pdf(document, pageCount: min(document.numberOfPages, maxPages))
    }

    /** Renders a PDF page on white at `pdfDotsPerInch`, honouring its crop box and rotation. */
    static func render(_ page: CGPDFPage) -> UIImage? {
        let box = page.getBoxRect(.cropBox)
        let isSideways = abs(page.rotationAngle) % 180 == 90
        let pageSize = isSideways ? CGSize(width: box.height, height: box.width) : box.size
        guard pageSize.width > 0, pageSize.height > 0 else { return nil }

        let scale = pdfRenderScale(for: pageSize)
        let pixelSize = CGSize(width: (pageSize.width * scale).rounded(), height: (pageSize.height * scale).rounded())

        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        return UIGraphicsImageRenderer(size: pixelSize, format: format).image { ctx in
            UIColor.white.setFill()
            ctx.fill(CGRect(origin: .zero, size: pixelSize))
            let cg = ctx.cgContext
            /* UIKit is top-left origin; PDF drawing expects bottom-left. */
            cg.translateBy(x: 0, y: pixelSize.height)
            cg.scaleBy(x: scale, y: -scale)
            cg.concatenate(page.getDrawingTransform(.cropBox,
                                                    rect: CGRect(origin: .zero, size: pageSize),
                                                    rotate: 0,
                                                    preserveAspectRatio: true))
            cg.drawPDFPage(page)
        }
    }

    /** 300 dpi, reduced only when the bitmap would exceed `maxPdfPagePixels`. */
    private static func pdfRenderScale(for pageSize: CGSize) -> CGFloat {
        let printScale = pdfDotsPerInch / pointsPerInch
        let budgetScale = (maxPdfPagePixels / (pageSize.width * pageSize.height)).squareRoot()
        return min(printScale, budgetScale)
    }
}
