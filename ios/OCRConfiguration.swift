import Foundation
import CoreGraphics

enum OCRConfiguration {

    /**
     Fixed in pixels, not a fraction of image height, so tall receipts keep
     their lines while specks are still dropped.
     */
    static let minimumTextHeightPixels: CGFloat = 8

    /** Minimum smaller / larger height ratio. */
    static let heightCompatibilityThreshold: Double = 0.40

    /** Vertical overlap / the smaller height. */
    static let overlapRatioThreshold: Double = 0.50

    /** Max centre distance, × the larger height. */
    static let centerlineDistanceFactor: Double = 0.70

    /** Max merged line height, × the larger height. Stacked = blocks overlap horizontally. */
    static let stackedGrowthLimit: Double = 1.2
    static let skewedGrowthLimit: Double = 2.0

    /** Gap, × median height, above which the space count follows the gap width. */
    static let adaptiveSpacingFactor: Double = 1.0

    /** Width of one space, × median height. */
    static let spaceWidthFactor: Double = 0.3

    static let maxSpaces: Int = 10
}
