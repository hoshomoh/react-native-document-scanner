import Foundation

/**
 Logging for the Document Scanner. Info, warning and debug messages are
 printed in debug builds only; errors are always printed.

 Never pass file paths, URIs or recognised text: receipts are personal data.
 */
enum Logger {
    private static let prefix = "[DocumentScanner]"

    static func info(_ message: String) {
        #if DEBUG
        print("\(prefix) Info: \(message)")
        #endif
    }

    static func warn(_ message: String) {
        #if DEBUG
        print("\(prefix) Warning: \(message)")
        #endif
    }

    static func error(_ message: String) {
        print("\(prefix) Error: \(message)")
    }

    static func debug(_ message: String) {
        #if DEBUG
        print("\(prefix) Debug: \(message)")
        #endif
    }
}
