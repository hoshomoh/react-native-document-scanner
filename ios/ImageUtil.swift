import Foundation
import UIKit
import CoreImage

/**
 Image operations shared by scanning and processing: filters, encoding and
 writing the output file.
 */
enum ImageUtil {

    /// One CoreImage context for the process: creating one per image is expensive.
    private static let ciContext = CIContext(options: [.cacheIntermediates: false])

    /* ----------------------------------------------------------------------- */
    /* Orientation & size                                                      */
    /* ----------------------------------------------------------------------- */

    /**
     Redraws an image so its pixel data is upright (`imageOrientation == .up`).
     Used for scanner pages; `processDocuments` sources are decoded upright by `SourceLoader`.
     */
    static func normalizedOrientation(_ image: UIImage) -> UIImage {
        guard image.imageOrientation != .up else { return image }
        let format = UIGraphicsImageRendererFormat()
        format.scale = image.scale
        format.opaque = true
        return UIGraphicsImageRenderer(size: image.size, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: image.size))
        }
    }

    /** Pixel dimensions of an image (not points). */
    static func pixelSize(of image: UIImage) -> (width: Int, height: Int) {
        if let cg = image.cgImage { return (cg.width, cg.height) }
        return (Int(image.size.width * image.scale), Int(image.size.height * image.scale))
    }

    /* ----------------------------------------------------------------------- */
    /* Filters                                                                 */
    /* ----------------------------------------------------------------------- */

    /**
     Applies a post-processing filter. Returns the input unchanged for `.color`
     and if CoreImage cannot produce an output.
     */
    static func applyFilter(_ image: UIImage, _ filter: ImageFilter) -> UIImage {
        guard filter != .color, let input = CIImage(image: image) else { return image }

        let output: CIImage?
        switch filter {
        case .color: output = input
        case .grayscale: output = grayscale(input)
        case .monochrome: output = monochrome(input)
        case .denoise: output = denoise(input)
        case .sharpen: output = sharpen(input)
        case .ocrOptimized: output = ocrOptimized(input)
        }

        guard let result = output,
              let cgImage = ciContext.createCGImage(result, from: result.extent) else { return image }
        return UIImage(cgImage: cgImage, scale: image.scale, orientation: image.imageOrientation)
    }

    /** Desaturates while preserving luminance (CIPhotoEffectMono). */
    private static func grayscale(_ input: CIImage) -> CIImage? {
        return applyCIFilter("CIPhotoEffectMono", to: input)
    }

    /** High-contrast black & white (CIPhotoEffectNoir). */
    private static func monochrome(_ input: CIImage) -> CIImage? {
        return applyCIFilter("CIPhotoEffectNoir", to: input)
    }

    /** Reduces speckle noise from low light or high ISO (CINoiseReduction). */
    private static func denoise(_ input: CIImage) -> CIImage? {
        return applyCIFilter("CINoiseReduction", to: input, parameters: [
            "inputNoiseLevel": FilterTuning.noiseLevel,
            "inputSharpness": FilterTuning.noiseReductionSharpness,
        ])
    }

    /** Sharpens edges without amplifying colour artefacts (CISharpenLuminance). */
    private static func sharpen(_ input: CIImage) -> CIImage? {
        return applyCIFilter("CISharpenLuminance", to: input, parameters: [
            kCIInputSharpnessKey: FilterTuning.sharpness,
        ])
    }

    /**
     Full OCR pipeline: denoise → sharpen → monochrome. Denoising first stops
     sharpening from amplifying noise; high-contrast B&W helps the OCR engine.
     A step that fails is skipped.
     */
    private static func ocrOptimized(_ input: CIImage) -> CIImage? {
        let denoised = denoise(input) ?? input
        let sharpened = sharpen(denoised) ?? denoised
        return monochrome(sharpened) ?? sharpened
    }

    private static func applyCIFilter(_ name: String, to input: CIImage, parameters: [String: Any] = [:]) -> CIImage? {
        guard let filter = CIFilter(name: name) else { return nil }
        filter.setValue(input, forKey: kCIInputImageKey)
        parameters.forEach { filter.setValue($0.value, forKey: $0.key) }
        return filter.outputImage
    }

    /// CoreImage filter strengths, tuned for printed text.
    private enum FilterTuning {
        static let noiseLevel = 0.02
        static let noiseReductionSharpness = 0.4
        static let sharpness = 0.8
    }

    /* ----------------------------------------------------------------------- */
    /* Encoding & files                                                        */
    /* ----------------------------------------------------------------------- */

    /**
     Encodes an image once; the same bytes are written to disk and, when
     requested, returned as base64.
     - Throws: `ScannerError.operationFailed` if the image cannot be encoded.
     */
    static func encode(_ image: UIImage, as format: ImageFormat, quality: CGFloat) throws -> Data {
        let data: Data?
        switch format {
        case .png: data = image.pngData()
        /* JPEG has no alpha: composite onto white first to avoid premultiplied-alpha artefacts. */
        case .jpg: data = opaque(image).jpegData(compressionQuality: quality)
        }
        guard let encoded = data else {
            throw ScannerError.operationFailed("Could not encode the page as \(format.rawValue)")
        }
        return encoded
    }

    /**
     Writes encoded page bytes to a new file in the app's temporary directory
     and returns its `file://` URI. Receipts are personal data, so the file is
     encrypted while the device is locked. The caller owns the file.
     */
    static func write(_ data: Data, as format: ImageFormat) throws -> String {
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("\(UUID().uuidString).\(format.fileExtension)")
        do {
            try data.write(to: url, options: [.atomic, .completeFileProtectionUnlessOpen])
            return url.absoluteString
        } catch {
            throw ScannerError.operationFailed("Could not write the output file")
        }
    }

    /** Draws an image onto an opaque white canvas, unless it is already opaque. */
    private static func opaque(_ image: UIImage) -> UIImage {
        if let alpha = image.cgImage?.alphaInfo, [.none, .noneSkipFirst, .noneSkipLast].contains(alpha) {
            return image
        }
        let format = UIGraphicsImageRendererFormat()
        format.scale = image.scale
        format.opaque = true
        return UIGraphicsImageRenderer(size: image.size, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: image.size))
        }
    }
}
