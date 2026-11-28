import Foundation

/**
 Blocking work goes here, not on Swift's cooperative thread pool, which must
 never be blocked. Serial on purpose: caps peak memory at one page's work even
 when several `processDocuments` calls overlap.
 */
enum WorkQueue {
    private static let queue = DispatchQueue(label: "com.documentscanner.work", qos: .userInitiated)

    static func run<T>(_ work: @escaping () throws -> T) async throws -> T {
        try await withCheckedThrowingContinuation { continuation in
            queue.async {
                continuation.resume(with: Result { try autoreleasepool(invoking: work) })
            }
        }
    }
}
