import Foundation

/**
 * Custom error types for the Document Scanner.
 * Each case maps to a `ScannerErrorCode` on the JavaScript side; the codes are
 * identical on Android so callers can branch on `error.code` on both platforms.
 */
enum ScannerError: Error {
    /// Device hardware or OS version is unsupported.
    case notSupported
    /// Invalid configuration or missing options.
    case configurationError(String)
    /// A source passed to processDocuments could not be read.
    case invalidSource(index: Int, reason: String)
    /// A runtime failure occurred during processing.
    case operationFailed(String)
    /// The user cancelled the scanning process.
    case canceled

    /// Any error as a `ScannerError`: scanner errors pass through, others become `operationFailed`.
    static func wrapping(_ error: Error) -> ScannerError {
        return (error as? ScannerError) ?? .operationFailed(error.localizedDescription)
    }

    /// Stable error code passed as the promise rejection code.
    var code: String {
        switch self {
        case .notSupported: return "NOT_SUPPORTED"
        case .configurationError: return "CONFIGURATION_ERROR"
        case .invalidSource: return "INVALID_SOURCE"
        case .operationFailed: return "OPERATION_FAILED"
        case .canceled: return "CANCELED"
        }
    }
}

extension ScannerError: LocalizedError {
    var errorDescription: String? {
        switch self {
        case .notSupported:
            return "Device does not support document scanning."
        case .configurationError(let msg):
            return "Configuration Error: \(msg)"
        case .invalidSource(let index, let reason):
            return "Invalid source at index \(index): \(reason)"
        case .operationFailed(let msg):
            return "Operation Failed: \(msg)"
        case .canceled:
            return "User canceled the scan."
        }
    }
}
