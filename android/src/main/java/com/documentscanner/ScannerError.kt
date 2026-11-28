package com.documentscanner

/** Codes must match ios/Errors.swift and `ScannerErrorCode` in src/NativeDocumentScanner.ts. */
sealed class ScannerError(val code: String, val message: String) {
    class NotSupported(detail: String? = null) :
        ScannerError("NOT_SUPPORTED", "Device does not support document scanning" + (detail?.let { ": $it" } ?: ""))

    class ConfigurationError(detail: String) : ScannerError("CONFIGURATION_ERROR", "Configuration Error: $detail")

    class InvalidSource(index: Int, reason: String) :
        ScannerError("INVALID_SOURCE", "Invalid source at index $index: $reason")

    class OperationFailed(detail: String) : ScannerError("OPERATION_FAILED", "Operation Failed: $detail")

    class Canceled : ScannerError("CANCELED", "User canceled the scan")
}

class ScannerException(val error: ScannerError) : Exception(error.message)
