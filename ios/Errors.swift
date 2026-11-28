import Foundation

enum ScannerError: Error {
    case notSupported
    case configurationError(String)
    case invalidSource(index: Int, reason: String)
    case operationFailed(String)
    case canceled

    static func wrapping(_ error: Error) -> ScannerError {
        return (error as? ScannerError) ?? .operationFailed(error.localizedDescription)
    }

    /// Must match JS `ScannerErrorCode` and the Android codes (ScannerError.kt).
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
