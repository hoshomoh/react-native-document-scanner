import Foundation
import VisionKit
import React

/**
 Native implementation behind the TurboModule (see DocumentScanner.mm).

 - `scanDocuments` presents VisionKit's document camera; only one can be open.
 - `processDocuments` reads images and PDFs; calls are independent, each with
   its own promise.
 Both hand every page to `ImageProcessor`.
 */
@objc(DocumentScannerManager)
public class DocumentScannerManager: NSObject, VNDocumentCameraViewControllerDelegate {

    /** The open scanner's promise and options. Only touched on the main thread. */
    private struct PendingScan {
        let resolve: RCTPromiseResolveBlock
        let reject: RCTPromiseRejectBlock
        let options: [String: Any]?
    }

    private var pendingScan: PendingScan?
    private weak var scannerController: VNDocumentCameraViewController?

    /* ----------------------------------------------------------------------- */
    /* scanDocuments                                                           */
    /* ----------------------------------------------------------------------- */

    @objc
    public func scanDocuments(_ options: NSDictionary?, resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }

            if self.pendingScan != nil {
                guard self.scannerIsGone else {
                    Self.reject(reject, .operationFailed("A scan is already in progress"))
                    return
                }
                /* The scanner left the screen without telling us (e.g. the host dismissed it). */
                self.finishScan(with: .operationFailed("The previous scanner closed without a result"))
            }

            guard VNDocumentCameraViewController.isSupported else {
                Self.reject(reject, .notSupported)
                return
            }
            guard let presenter = self.topMostViewController() else {
                Self.reject(reject, .operationFailed("Could not find a view controller to present the scanner"))
                return
            }

            let scanner = VNDocumentCameraViewController()
            scanner.delegate = self
            scanner.modalPresentationStyle = .fullScreen
            self.scannerController = scanner
            self.pendingScan = PendingScan(resolve: resolve, reject: reject, options: options as? [String: Any])
            presenter.present(scanner, animated: true)
        }
    }

    /// True when a scan is pending but its scanner is no longer on screen.
    private var scannerIsGone: Bool {
        guard let scanner = scannerController else { return true }
        return scanner.viewIfLoaded?.window == nil && !scanner.isBeingPresented
    }

    /* ----------------------------------------------------------------------- */
    /* processDocuments                                                        */
    /* ----------------------------------------------------------------------- */

    @objc
    public func processDocuments(_ options: NSDictionary, resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        Task(priority: .userInitiated) {
            do {
                let results = try await Self.process(options as? [String: Any])
                resolve(results.map(\.dictionary))
            } catch {
                Self.reject(reject, ScannerError.wrapping(error))
            }
        }
    }

    /**
     Opens every source first (so a bad one fails before any OCR work), then
     renders and processes one page at a time.
     */
    private static func process(_ dictionary: [String: Any]?) async throws -> [ScanResult] {
        guard let options = ProcessOptions(from: dictionary) else {
            throw ScannerError.configurationError("'images' must be an array of strings")
        }
        guard !options.images.isEmpty else {
            throw ScannerError.configurationError("No images provided to process")
        }

        let sources = try await WorkQueue.run {
            try options.images.enumerated().map { index, source in
                try SourceLoader.open(source, index: index, maxPdfPages: options.maxPdfPages)
            }
        }

        var results: [ScanResult] = []
        for (sourceIndex, source) in sources.enumerated() {
            for pageIndex in 0..<source.pageCount {
                /* A missing or empty PDF page is skipped; pageIndex stays the real page number. */
                guard let image = try await WorkQueue.run({ source.renderPage(at: pageIndex) }) else { continue }
                let page = ImageProcessor.Page(image: image, sourceIndex: sourceIndex, pageIndex: pageIndex)
                results.append(try await ImageProcessor.process(page, options: options))
            }
        }
        return results
    }

    /* ----------------------------------------------------------------------- */
    /* VNDocumentCameraViewControllerDelegate                                  */
    /* ----------------------------------------------------------------------- */

    public func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFinishWith scan: VNDocumentCameraScan) {
        controller.dismiss(animated: true) { [weak self] in
            self?.processScan(scan)
        }
    }

    public func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {
        controller.dismiss(animated: true) { [weak self] in
            self?.finishScan(with: .canceled)
        }
    }

    public func documentCameraViewController(_ controller: VNDocumentCameraViewController, didFailWithError error: Error) {
        controller.dismiss(animated: true) { [weak self] in
            self?.finishScan(with: .operationFailed(error.localizedDescription))
        }
    }

    /* ----------------------------------------------------------------------- */
    /* Private helpers                                                         */
    /* ----------------------------------------------------------------------- */

    private func processScan(_ scan: VNDocumentCameraScan) {
        guard let scanState = pendingScan else { return }
        clearScanState()

        let options = ScanOptions(from: scanState.options)
        let pageCount = min(scan.pageCount, options.maxPageCount ?? scan.pageCount)
        /* VisionKit's scan object is read on the main thread, where its delegate delivered it. */
        let pages = (0..<pageCount).map { index in
            ImageProcessor.Page(
                image: ImageUtil.normalizedOrientation(scan.imageOfPage(at: index)),
                sourceIndex: index,
                pageIndex: 0
            )
        }

        Task(priority: .userInitiated) {
            do {
                var results: [ScanResult] = []
                for page in pages {
                    results.append(try await ImageProcessor.process(page, options: options))
                }
                scanState.resolve(results.map(\.dictionary))
            } catch {
                Self.reject(scanState.reject, ScannerError.wrapping(error))
            }
        }
    }

    private func finishScan(with error: ScannerError) {
        if let reject = pendingScan?.reject {
            Self.reject(reject, error)
        }
        clearScanState()
    }

    private func clearScanState() {
        pendingScan = nil
        scannerController = nil
    }

    /** The view controller on top of the key window, skipping one that is being dismissed. */
    private func topMostViewController() -> UIViewController? {
        let window = UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .flatMap(\.windows)
            .first(where: \.isKeyWindow)
        var top = window?.rootViewController
        while let presented = top?.presentedViewController, !presented.isBeingDismissed {
            top = presented
        }
        return top
    }

    private static func reject(_ reject: RCTPromiseRejectBlock, _ error: ScannerError) {
        reject(error.code, error.localizedDescription, error)
    }
}
