import Foundation
import UIKit
import CoreImage

enum ImageUtil {

    /// Shared: Apple advises against creating many CIContexts.
    private static let ciContext = CIContext(options: [.cacheIntermediates: false])

    static func normalizedOrientation(_ image: UIImage) -> UIImage {
        guard image.imageOrientation != .up else { return image }
        let format = UIGraphicsImageRendererFormat()
        format.scale = image.scale
        format.opaque = true
        return UIGraphicsImageRenderer(size: image.size, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: image.size))
        }
    }

    static func pixelSize(of image: UIImage) -> (width: Int, height: Int) {
        if let cg = image.cgImage { return (cg.width, cg.height) }
        return (Int(image.size.width * image.scale), Int(image.size.height * image.scale))
    }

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

    private static func grayscale(_ input: CIImage) -> CIImage? {
        return applyCIFilter("CIPhotoEffectMono", to: input)
    }

    private static func monochrome(_ input: CIImage) -> CIImage? {
        return applyCIFilter("CIPhotoEffectNoir", to: input)
    }

    private static func denoise(_ input: CIImage) -> CIImage? {
        return applyCIFilter("CINoiseReduction", to: input, parameters: [
            "inputNoiseLevel": FilterTuning.noiseLevel,
            "inputSharpness": FilterTuning.noiseReductionSharpness,
        ])
    }

    private static func sharpen(_ input: CIImage) -> CIImage? {
        return applyCIFilter("CISharpenLuminance", to: input, parameters: [
            kCIInputSharpnessKey: FilterTuning.sharpness,
        ])
    }

    /** Denoise before sharpening, or sharpening amplifies the noise. */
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

    private enum FilterTuning {
        static let noiseLevel = 0.02
        static let noiseReductionSharpness = 0.4
        static let sharpness = 0.8
    }

    static func encode(_ image: UIImage, as format: ImageFormat, quality: CGFloat) throws -> Data {
        let data: Data?
        switch format {
        case .png: data = image.pngData()
        case .jpg: data = opaque(image).jpegData(compressionQuality: quality)
        }
        guard let encoded = data else {
            throw ScannerError.operationFailed("Could not encode the page as \(format.rawValue)")
        }
        return encoded
    }

    /** Protected because receipts are personal data. Never deleted here: the app owns the file. */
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
