package com.documentscanner

import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.ReadableType

private fun ReadableMap?.has(key: String): Boolean = this != null && hasKey(key) && !isNull(key)

private fun ReadableMap?.int(key: String, fallback: Int): Int =
    if (has(key)) this!!.getDouble(key).toInt() else fallback

private fun ReadableMap?.double(key: String, fallback: Double): Double =
    if (has(key)) this!!.getDouble(key) else fallback

private fun ReadableMap?.boolean(key: String, fallback: Boolean): Boolean =
    if (has(key)) this!!.getBoolean(key) else fallback

private fun ReadableMap?.string(key: String): String? =
    if (has(key)) this!!.getString(key) else null

private const val MAX_PAGES = 100

private const val MIN_QUALITY = 0.1

private val FILTERS = setOf("color", "grayscale", "monochrome", "denoise", "sharpen", "ocrOptimized")
private val SCANNER_MODES = setOf("full", "baseWithFilter", "base")

/** Malformed values (e.g. a string for a number) make React Native's getters throw. */
abstract class BaseOptions(options: ReadableMap?, defaultIncludeText: Boolean) {
    val quality: Double = options.double("quality", 1.0).coerceIn(MIN_QUALITY, 1.0)

    val format: String = if (options.string("format") == "png") "png" else "jpg"

    val filter: String = options.string("filter")?.takeIf { it in FILTERS } ?: "color"

    val includeBase64: Boolean = options.boolean("includeBase64", false)
    val includeText: Boolean = options.boolean("includeText", defaultIncludeText)

    val textVersion: Int = if (options.int("textVersion", 2) == 1) 1 else 2

    val mimeType: String get() = if (format == "png") "image/png" else "image/jpeg"

    val fileExtension: String get() = format
}

class ScanOptions(options: ReadableMap?) : BaseOptions(options, defaultIncludeText = false) {
    val maxPageCount: Int = options.int("maxPageCount", 0).let { if (it <= 0) 0 else it.coerceAtMost(MAX_PAGES) }

    val scannerMode: String = options.string("scannerMode")?.takeIf { it in SCANNER_MODES } ?: "full"

    val galleryImportAllowed: Boolean = options.boolean("galleryImportAllowed", true)
}

class ProcessOptions(options: ReadableMap?) : BaseOptions(options, defaultIncludeText = true) {
    /** Non-strings stay as null so later sources keep their index. */
    val images: List<String?> = readSources(options)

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
