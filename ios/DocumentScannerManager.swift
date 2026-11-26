import Foundation
import VisionKit
import React

/**
 The core native implementation of the Document Scanner.

 This class handles:
 1. Interfacing with `VNDocumentCameraViewController`.
 2. Managing the scanning session lifecycle.
 3. Delegating processing to `ImageProcessor`.

 Only one scanner UI can be open at a time; `processDocuments` calls are
 independent of it and of each other, each with its own promise.
 */
@objc(DocumentScannerManager)
public class DocumentScannerManager: NSObject, VNDocumentCameraViewControllerDelegate {

  /* Pending scanDocuments promise. Only touched on the main thread. */
  private var scanResolve: RCTPromiseResolveBlock?
  private var scanReject: RCTPromiseRejectBlock?
  private var scanOptions: [String: Any]?

  /* ----------------------------------------------------------------------- */
  /* Scan Operations                                                         */
  /* ----------------------------------------------------------------------- */

  @objc
  public func scanDocuments(_ options: NSDictionary?, resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
    DispatchQueue.main.async { [weak self] in
      guard let self = self else { return }

      guard self.scanResolve == nil else {
        DocumentScannerManager.reject(reject, .operationFailed("A scan is already in progress"))
        return
      }

      guard VNDocumentCameraViewController.isSupported else {
        DocumentScannerManager.reject(reject, .notSupported)
        return
      }

      guard let topController = self.topMostViewController() else {
        DocumentScannerManager.reject(reject, .operationFailed("Could not find top view controller."))
        return
      }

      self.scanResolve = resolve
      self.scanReject = reject
      self.scanOptions = options as? [String: Any]

      let scannerViewController = VNDocumentCameraViewController()
      scannerViewController.delegate = self
      scannerViewController.modalPresentationStyle = .fullScreen
      topController.present(scannerViewController, animated: true, completion: nil)
    }
  }

  /* ----------------------------------------------------------------------- */
  /* Process Operations                                                      */
  /* ----------------------------------------------------------------------- */
  @objc
  public func processDocuments(_ options: NSDictionary, resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
    Task(priority: .userInitiated) {
      guard let opts = ProcessOptions(from: options as? [String: Any]) else {
        DocumentScannerManager.reject(reject, .configurationError("Missing 'images' array in options"))
        return
      }
      guard !opts.images.isEmpty else {
        DocumentScannerManager.reject(reject, .configurationError("No images provided to process"))
        return
      }

      do {
        /* Load every source first so a bad source fails fast, before any OCR work. */
        var pages: [ImageProcessor.Page] = []
        for (sourceIndex, source) in opts.images.enumerated() {
          let images = try ImageUtil.loadPages(from: source, index: sourceIndex, maxPdfPages: opts.maxPdfPages)
          for (pageIndex, image) in images.enumerated() {
            pages.append(ImageProcessor.Page(image: image, sourceIndex: sourceIndex, pageIndex: pageIndex))
          }
        }

        /* Process all pages — async, never blocks the UI thread */
        let results = await ImageProcessor.processAll(pages, options: opts)
        resolve(results.map { $0.dictionary })
      } catch let error as ScannerError {
        DocumentScannerManager.reject(reject, error)
      } catch {
        DocumentScannerManager.reject(reject, .operationFailed(error.localizedDescription))
      }
    }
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
  /* Private Helpers                                                         */
  /* ----------------------------------------------------------------------- */

  private func processScan(_ scan: VNDocumentCameraScan) {
    guard let resolve = scanResolve else { return }
    let opts = ScanOptions(from: scanOptions, fallbackPageCount: scan.pageCount)
    let pageLimit = opts.maxPageCount == 0 ? scan.pageCount : min(scan.pageCount, opts.maxPageCount)

    /* Collect upright images from the scan while still on the main thread. */
    var pages: [ImageProcessor.Page] = []
    for i in 0..<pageLimit {
      let image = ImageUtil.normalizedOrientation(scan.imageOfPage(at: i))
      pages.append(ImageProcessor.Page(image: image, sourceIndex: i, pageIndex: 0))
    }
    clearScanState()

    Task(priority: .userInitiated) {
      /* Process all images — async, never blocks the UI thread */
      let results = await ImageProcessor.processAll(pages, options: opts)
      resolve(results.map { $0.dictionary })
    }
  }

  private func finishScan(with error: ScannerError) {
    if let reject = scanReject {
      DocumentScannerManager.reject(reject, error)
    }
    clearScanState()
  }

  private func clearScanState() {
    scanResolve = nil
    scanReject = nil
    scanOptions = nil
  }

  private func topMostViewController() -> UIViewController? {
    let window = UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .flatMap { $0.windows }
      .first { $0.isKeyWindow }
    var top = window?.rootViewController
    while let presented = top?.presentedViewController {
      top = presented
    }
    return top
  }

  private static func reject(_ reject: RCTPromiseRejectBlock, _ error: ScannerError) {
    reject(error.code, error.localizedDescription, error)
  }
}
