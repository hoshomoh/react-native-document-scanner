package com.documentscanner

import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReadableType

/** True when the map has `key` with a non-null value (JS `undefined` and `null` both count as absent). */
private fun ReadableMap?.has(key: String): Boolean = this != null && hasKey(key) && !isNull(key)

/**
 * Reads a number option as Int. Uses getDouble because a TypeScript `number`
 * always arrives as a JSI double.
 */
private fun ReadableMap?.int(key: String, fallback: Int): Int =
    if (has(key)) this!!.getDouble(key).toInt() else fallback

private fun ReadableMap?.double(key: String, fallback: Double): Double =
    if (has(key)) this!!.getDouble(key) else fallback

private fun ReadableMap?.boolean(key: String, fallback: Boolean): Boolean =
    if (has(key)) this!!.getBoolean(key) else fallback

private fun ReadableMap?.string(key: String): String? =
    if (has(key)) this!!.getString(key) else null

/** Highest page count accepted for scans and per PDF. */
private const val MAX_PAGES = 100

/** Lowest JPEG quality accepted (lower values produce unreadable images). */
private const val MIN_QUALITY = 0.1

private val FILTERS = setOf("color", "grayscale", "monochrome", "denoise", "sharpen", "ocrOptimized")
private val SCANNER_MODES = setOf("full", "baseWithFilter", "base")

/**
 * Options shared by scanDocuments() and processDocuments().
 * Parsing throws on malformed values (e.g. a string where a number is expected);
 * callers turn that into CONFIGURATION_ERROR.
 */
abstract class BaseOptions(options: ReadableMap?, defaultIncludeText: Boolean) {
    /** JPEG quality, clamped to [0.1, 1.0]. */
    val quality: Double = options.double("quality", 1.0).coerceIn(MIN_QUALITY, 1.0)

    /** Output format: "jpg" (default) or "png". */
    val format: String = if (options.string("format") == "png") "png" else "jpg"

    /** Post-processing filter; unknown values fall back to "color". */
    val filter: String = options.string("filter")?.takeIf { it in FILTERS } ?: "color"

    val includeBase64: Boolean = options.boolean("includeBase64", false)
    val includeText: Boolean = options.boolean("includeText", defaultIncludeText)

    /** OCR engine version: 1 (raw) or 2 (layout heuristics, default). */
    val textVersion: Int = if (options.int("textVersion", 2) == 1) 1 else 2

    /** MIME type of the files this configuration writes. */
    val mimeType: String get() = if (format == "png") "image/png" else "image/jpeg"

    /** File extension of the files this configuration writes. */
    val fileExtension: String get() = format
}

/** Options for scanDocuments(). */
class ScanOptions(options: ReadableMap?) : BaseOptions(options, defaultIncludeText = false) {
    /** Maximum pages to scan: 0 = no limit, otherwise clamped to [1, 100]. */
    val maxPageCount: Int = options.int("maxPageCount", 0).let { if (it <= 0) 0 else it.coerceAtMost(MAX_PAGES) }

    /** ML Kit scanner mode: "full" (default), "baseWithFilter" or "base". */
    val scannerMode: String = options.string("scannerMode")?.takeIf { it in SCANNER_MODES } ?: "full"

    /** Whether the scanner UI offers gallery import. Default true. */
    val galleryImportAllowed: Boolean = options.boolean("galleryImportAllowed", true)
}

/** Options for processDocuments(). */
class ProcessOptions(options: ReadableMap?) : BaseOptions(options, defaultIncludeText = true) {
    /**
     * The sources, in input order. Entries that are not strings are kept as null
     * so later sources keep their index; they are rejected with INVALID_SOURCE.
     */
    val images: List<String?> = readSources(options)

    /** Pages rendered from each PDF: 0 or absent = all pages up to 100, otherwise clamped to [1, 100]. */
    val maxPdfPages: Int = options.int("maxPageCount", 0).let { if (it <= 0) MAX_PAGES else it.coerceAtMost(MAX_PAGES) }

    private companion object {
        fun readSources(options: ReadableMap?): List<String?> {
            if (!options.has("images")) return emptyList()
            val array = options!!.getArray("images") ?: return emptyList()
            return (0 until array.size()).map { i ->
                if (array.getType(i) == ReadableType.String) array.getString(i) else null
            }
        }
    }
}
