import Foundation

/**
 Runs blocking work — decoding, PDF rendering, CoreImage filters, encoding and
 synchronous Vision requests — on one serial queue instead of Swift's
 cooperative thread pool, which must never be blocked.

 The queue is serial on purpose: it caps peak memory at one page's worth of
 work, even when several `processDocuments` calls run at the same time.
 */
enum WorkQueue {
    private static let queue = DispatchQueue(label: "com.documentscanner.work", qos: .userInitiated)

    /** Runs `work` on the work queue inside an autorelease pool and returns its result. */
    static func run<T>(_ work: @escaping () throws -> T) async throws -> T {
        try await withCheckedThrowingContinuation { continuation in
            queue.async {
                continuation.resume(with: Result { try autoreleasepool(invoking: work) })
            }
        }
    }
}
