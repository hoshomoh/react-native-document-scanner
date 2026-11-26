import Foundation
import UIKit
import CoreImage

/**
 Utility class for image operations.
 Handles filtering, encoding, and file system operations.
 */
public class ImageUtil {
    
    /* ----------------------------------------------------------------------- */
    /* Loading                                                                 */
    /* ----------------------------------------------------------------------- */
    
    /**
     Loads every page of a source: one image for an image source, one rendered
     image per page (up to `maxPdfPages`) for a PDF. Images are returned with
     `.up` orientation so OCR, filters and saved files all see upright pixels.
     - Parameters:
       - source: A file URI, absolute path, data URI or raw base64 string.
       - index: Position of the source in the request, used in error messages.
       - maxPdfPages: Upper bound on pages rendered from a PDF.
     - Throws: `ScannerError.invalidSource` when the source cannot be read or decoded.
     */
    public static func loadPages(from source: String, index: Int, maxPdfPages: Int) throws -> [UIImage] {
        let data = try readData(from: source, index: index)

        if isPDF(data) {
            let pages = try renderPDF(data, index: index, maxPages: maxPdfPages)
            if pages.isEmpty {
                throw ScannerError.invalidSource(index: index, reason: "PDF has no pages")
            }
            return pages
        }

        guard let image = UIImage(data: data) else {
            throw ScannerError.invalidSource(index: index, reason: "Not a decodable image or PDF")
        }
        return [normalizedOrientation(image)]
    }

    /** Reads the raw bytes behind a source string. */
    private static func readData(from source: String, index: Int) throws -> Data {
        if source.hasPrefix("ph://") || source.hasPrefix("assets-library://") {
            throw ScannerError.invalidSource(
                index: index,
                reason: "Photos library identifiers (ph://) are not supported. Pass the file:// URI your image picker returns."
            )
        }

        /* File URL (file:// or absolute path) */
        if source.hasPrefix("file://") || source.hasPrefix("/") {
            let url = source.hasPrefix("file://")
                ? (URL(string: source) ?? URL(fileURLWithPath: String(source.dropFirst(7))))
                : URL(fileURLWithPath: source)
            do {
                return try Data(contentsOf: url, options: .mappedIfSafe)
            } catch {
                throw ScannerError.invalidSource(index: index, reason: "Cannot read file: \(error.localizedDescription)")
            }
        }

        /* Data URI (e.g., data:image/png;base64,... or data:application/pdf;base64,...) */
        if source.hasPrefix("data:") {
            guard let commaIndex = source.firstIndex(of: ","),
                  let data = Data(base64Encoded: String(source[source.index(after: commaIndex)...]),
                                  options: .ignoreUnknownCharacters) else {
                throw ScannerError.invalidSource(index: index, reason: "Malformed data URI")
            }
            return data
        }

        /* Raw base64 string */
        if let data = Data(base64Encoded: source, options: .ignoreUnknownCharacters), !data.isEmpty {
            return data
        }

        throw ScannerError.invalidSource(index: index, reason: "Unsupported source format")
    }

    /** True when the bytes start with the PDF signature `%PDF`. */
    static func isPDF(_ data: Data) -> Bool {
        return data.count >= 4 && data.prefix(4).elementsEqual([0x25, 0x50, 0x44, 0x46])
    }

    /// Longest side, in pixels, of a rendered PDF page (≈ A4 at 300 dpi).
    private static let pdfTargetLongSide: CGFloat = 2480

    /**
     Renders PDF pages to opaque images on a white background, honouring each
     page's crop box and rotation.
     */
    private static func renderPDF(_ data: Data, index: Int, maxPages: Int) throws -> [UIImage] {
        guard let provider = CGDataProvider(data: data as CFData),
              let document = CGPDFDocument(provider) else {
            throw ScannerError.invalidSource(index: index, reason: "Cannot open PDF")
        }
        if document.isEncrypted && !document.isUnlocked && !document.unlockWithPassword("") {
            throw ScannerError.invalidSource(index: index, reason: "PDF is password protected")
        }

        let pageCount = min(document.numberOfPages, maxPages)
        var images: [UIImage] = []
        for pageNumber in stride(from: 1, through: pageCount, by: 1) {
            guard let page = document.page(at: pageNumber) else { continue }

            let box = page.getBoxRect(.cropBox)
            let rotated = abs(page.rotationAngle) % 180 == 90
            let pageSize = rotated ? CGSize(width: box.height, height: box.width) : box.size
            guard pageSize.width > 0, pageSize.height > 0 else { continue }

            let scale = min(4.0, pdfTargetLongSide / max(pageSize.width, pageSize.height))
            let pixelSize = CGSize(width: (pageSize.width * scale).rounded(), height: (pageSize.height * scale).rounded())

            let format = UIGraphicsImageRendererFormat()
            format.scale = 1
            format.opaque = true
            let image = UIGraphicsImageRenderer(size: pixelSize, format: format).image { ctx in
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
            images.append(image)
        }
        return images
    }

    /**
     Redraws an image so its pixel data is upright (`imageOrientation == .up`).
     Photos from the camera roll often store rotated pixels plus an EXIF
     orientation flag; Vision and CoreImage read the raw pixels, so without
     this step OCR runs on a sideways image.
     */
    public static func normalizedOrientation(_ image: UIImage) -> UIImage {
        guard image.imageOrientation != .up else { return image }
        let format = UIGraphicsImageRendererFormat()
        format.scale = image.scale
        return UIGraphicsImageRenderer(size: image.size, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: image.size))
        }
    }

    /** Pixel dimensions of an image (not points). */
    public static func pixelSize(of image: UIImage) -> (width: Int, height: Int) {
        if let cg = image.cgImage { return (cg.width, cg.height) }
        return (Int(image.size.width * image.scale), Int(image.size.height * image.scale))
    }
    
    /* ----------------------------------------------------------------------- */
    /* Filtering                                                               */
    /* ----------------------------------------------------------------------- */
    
    /**
     Applies a CoreImage filter to the image.
     - Parameters:
       - image: The input UIImage.
       - filterType: The filter name ('grayscale', 'monochrome', 'denoise', 'sharpen', 'ocrOptimized').
     - Returns: The filtered UIImage, or nil if filtering fails.
     */
    public static func applyFilter(_ image: UIImage, filterType: String) -> UIImage? {
        if filterType == "color" { return image }
        
        guard let ciImage = CIImage(image: image) else { return nil }
        
        let outputImage: CIImage?
        
        switch filterType {
        case "grayscale":
            outputImage = applyGrayscale(ciImage)
        case "monochrome":
            outputImage = applyMonochrome(ciImage)
        case "denoise":
            outputImage = applyDenoise(ciImage)
        case "sharpen":
            outputImage = applySharpen(ciImage)
        case "ocrOptimized":
            outputImage = applyOcrOptimizedPipeline(ciImage)
        default:
            return image
        }
        
        guard let finalCIImage = outputImage else { return nil }
        
        let context = CIContext(options: nil)
        if let cgImage = context.createCGImage(finalCIImage, from: finalCIImage.extent) {
            return UIImage(cgImage: cgImage, scale: image.scale, orientation: image.imageOrientation)
        }
        
        return nil
    }
    
    /* ----------------------------------------------------------------------- */
    /* Filter Helpers                                                          */
    /* ----------------------------------------------------------------------- */
    
    /**
     Applies a grayscale filter using CIPhotoEffectMono.
     Desaturates the image while preserving luminance values.
     
     - Parameter input: The source CIImage to filter.
     - Returns: The grayscale CIImage, or nil if the filter is unavailable.
     */
    private static func applyGrayscale(_ input: CIImage) -> CIImage? {
        guard let filter = CIFilter(name: "CIPhotoEffectMono") else { return nil }
        filter.setValue(input, forKey: kCIInputImageKey)
        return filter.outputImage
    }
    
    /**
     Applies a high-contrast monochrome filter using CIPhotoEffectNoir.
     Creates a dramatic black & white effect ideal for document scanning.
     
     - Parameter input: The source CIImage to filter.
     - Returns: The monochrome CIImage, or nil if the filter is unavailable.
     */
    private static func applyMonochrome(_ input: CIImage) -> CIImage? {
        guard let filter = CIFilter(name: "CIPhotoEffectNoir") else { return nil }
        filter.setValue(input, forKey: kCIInputImageKey)
        return filter.outputImage
    }
    
    /**
     Applies noise reduction using CINoiseReduction.
     Reduces speckle noise in images captured in low-light or with high ISO.
     Useful for improving OCR accuracy on noisy photographs.
     
     - Parameter input: The source CIImage to filter.
     - Returns: The denoised CIImage, or nil if the filter is unavailable.
     - Note: Uses inputNoiseLevel=0.02 and inputSharpness=0.4 for balanced results.
     */
    private static func applyDenoise(_ input: CIImage) -> CIImage? {
        guard let filter = CIFilter(name: "CINoiseReduction") else { return nil }
        filter.setValue(input, forKey: kCIInputImageKey)
        filter.setValue(0.02, forKey: "inputNoiseLevel")
        filter.setValue(0.4, forKey: "inputSharpness")
        return filter.outputImage
    }
    
    /**
     Applies luminance-based sharpening using CISharpenLuminance.
     Enhances edge clarity without amplifying color artifacts.
     Improves OCR accuracy on blurry or soft-focused text.
     
     - Parameter input: The source CIImage to filter.
     - Returns: The sharpened CIImage, or nil if the filter is unavailable.
     - Note: Uses sharpness=0.8 for noticeable but not over-aggressive enhancement.
     */
    private static func applySharpen(_ input: CIImage) -> CIImage? {
        guard let filter = CIFilter(name: "CISharpenLuminance") else { return nil }
        filter.setValue(input, forKey: kCIInputImageKey)
        filter.setValue(0.8, forKey: kCIInputSharpnessKey)
        return filter.outputImage
    }
    
    /**
     Applies the full OCR optimization pipeline: denoise → sharpen → monochrome.
     
     This is the recommended filter for maximum text recognition accuracy:
     1. **Denoise**: Removes noise that would otherwise be amplified by sharpening.
     2. **Sharpen**: Enhances edge clarity for better character recognition.
     3. **Monochrome**: High-contrast B&W improves OCR engine performance.
     
     - Parameter input: The source CIImage to process.
     - Returns: The fully processed CIImage, or the input if any step fails.
     */
    private static func applyOcrOptimizedPipeline(_ input: CIImage) -> CIImage? {
        var processed = input
        
        // Step 1: Denoise
        if let denoised = applyDenoise(processed) { processed = denoised }
        
        // Step 2: Sharpen
        if let sharpened = applySharpen(processed) { processed = sharpened }
        
        // Step 3: Monochrome (high contrast B&W)
        if let mono = applyMonochrome(processed) { processed = mono }
        
        return processed
    }
    
    /* ----------------------------------------------------------------------- */
    /* Encoding                                                                */
    /* ----------------------------------------------------------------------- */
    
    /**
     Converts an image to Base64 string.
     - Parameters:
       - image: The image to encode.
       - format: "jpg" or "png".
       - quality: Compression quality for JPEG.
     - Returns: Base64 encoded string, or nil if encoding fails.
     */
    public static func base64(from image: UIImage, format: String, quality: CGFloat) -> String? {
        let data = imageData(from: image, format: format, quality: quality)
        return data?.base64EncodedString()
    }
    
    /* ----------------------------------------------------------------------- */
    /* File Operations                                                         */
    /* ----------------------------------------------------------------------- */
    
    /**
     Generates a unique file path in the temporary directory.
     - Parameter format: The file extension (e.g., "jpg", "png").
     - Returns: A unique URL.
     */
    public static func createTempFileURL(format: String) -> URL {
        let fileManager = FileManager.default
        let tempDir = fileManager.temporaryDirectory
        let uuid = UUID().uuidString
        let fileName = "\(uuid).\(format)"
        return tempDir.appendingPathComponent(fileName)
    }
    
    /**
     Saves a UIImage to the file system.
     - Parameters:
       - image: The image to save.
       - quality: Compression quality (0.0 - 1.0).
       - format: "jpg" or "png".
     - Returns: The absolute path string of the saved file.
     */
    public static func saveImage(_ image: UIImage, quality: CGFloat, format: String) throws -> (uri: String, size: Int) {
        let fileURL = createTempFileURL(format: format)

        guard let data = imageData(from: image, format: format, quality: quality) else {
            throw ScannerError.operationFailed("Could not generate data for image.")
        }

        do {
            try data.write(to: fileURL)
            return (fileURL.absoluteString, data.count)
        } catch {
            throw ScannerError.operationFailed(error.localizedDescription)
        }
    }
    
    /* ----------------------------------------------------------------------- */
    /* Private Helpers                                                         */
    /* ----------------------------------------------------------------------- */
    
    /**
     Converts a UIImage to Data in the specified format.
     - Parameters:
       - image: The image to convert.
       - format: "jpg" or "png".
       - quality: Compression quality for JPEG.
     - Returns: Image data, or nil if conversion fails.
     */
    private static func imageData(from image: UIImage, format: String, quality: CGFloat) -> Data? {
        if format == "png" {
            return image.pngData()
        } else {
            /* Strip alpha before JPEG encoding to avoid AlphaPremulLast warnings.
               JPEG has no alpha channel, so composite onto white first. */
            return renderOpaque(image).jpegData(compressionQuality: quality)
        }
    }

    /**
     Renders a UIImage into an opaque RGB context, compositing onto white.
     Used to strip the alpha channel before JPEG encoding.
     - Parameter image: The source image (may have alpha).
     - Returns: An opaque UIImage with no alpha channel.
     */
    private static func renderOpaque(_ image: UIImage) -> UIImage {
        /* If already opaque, skip the redraw entirely. */
        if let cgImage = image.cgImage {
            let alpha = cgImage.alphaInfo
            if alpha == .none || alpha == .noneSkipFirst || alpha == .noneSkipLast {
                return image
            }
        }
        let rendererFormat = UIGraphicsImageRendererFormat()
        rendererFormat.scale = image.scale
        rendererFormat.opaque = true
        return UIGraphicsImageRenderer(size: image.size, format: rendererFormat).image { _ in
            image.draw(in: CGRect(origin: .zero, size: image.size))
        }
    }
}
