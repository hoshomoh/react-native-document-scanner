package com.documentscanner

/**
 * Represents structured errors returned to the React Native layer.
 * Codes match iOS and the `ScannerErrorCode` enum on the JavaScript side.
 */
sealed class ScannerError(val code: String, val message: String) {
    /** The device hardware or OS version does not support scanning. */
    class NotSupported(detail: String? = null) :
        ScannerError("NOT_SUPPORTED", "Device does not support document scanning" + (detail?.let { ": $it" } ?: ""))

    /** The provided options were invalid or missing required fields. */
    class ConfigurationError(detail: String) : ScannerError("CONFIGURATION_ERROR", "Configuration Error: $detail")

    /** A source passed to processDocuments could not be read. */
    class InvalidSource(index: Int, reason: String) :
        ScannerError("INVALID_SOURCE", "Invalid source at index $index: $reason")

    /** A runtime error occurred during scanning or processing. */
    class OperationFailed(detail: String) : ScannerError("OPERATION_FAILED", "Operation Failed: $detail")

    /** The user manually cancelled the scanner interface. */
    class Canceled : ScannerError("CANCELED", "User canceled the scan")
}

/** Throwable carrier for a [ScannerError], so loaders can abort a whole request. */
class ScannerException(val error: ScannerError) : Exception(error.message)
