package com.documentscanner

object OCRConfiguration {
    
    
    /** Minimum smaller / larger height ratio of an element and a line to merge them. */
    const val HEIGHT_COMPATIBILITY_THRESHOLD: Double = 0.40
    
    /** Vertical intersection divided by the smaller height. */
    const val OVERLAP_RATIO_THRESHOLD: Double = 0.50
    
    /** Max distance between centerlines, in multiples of the larger height. */
    const val CENTERLINE_DISTANCE_FACTOR: Double = 0.70
    
    /**
     * Max merged line height, in multiples of the larger height. STACKED applies
     * when the element overlaps the line horizontally.
     */
    const val STACKED_GROWTH_LIMIT: Double = 1.2
    const val SKEWED_GROWTH_LIMIT: Double = 2.0

    /** Overlap ratios closer than this are tied; the closer centerline wins. */
    const val OVERLAP_TIE_TOLERANCE: Double = 0.01
    
    
    /** Gaps wider than this many median heights get proportional spacing, not one space. */
    const val ADAPTIVE_SPACING_FACTOR: Double = 1.0
    
    /** Width of one space, in median heights. */
    const val SPACE_WIDTH_FACTOR: Double = 0.3
    
    const val MAX_SPACES: Int = 10
}
