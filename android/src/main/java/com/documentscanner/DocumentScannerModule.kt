package com.documentscanner

import android.app.Activity
import android.content.Intent
import android.net.Uri
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.bridge.WritableArray
import com.google.mlkit.common.MlKitException
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * The Document Scanner TurboModule:
 * - scanDocuments opens the ML Kit document scanner and processes its pages.
 * - processDocuments processes existing images and PDFs.
 */
class DocumentScannerModule(reactContext: ReactApplicationContext) :
  NativeDocumentScannerSpec(reactContext), ActivityEventListener {

  /** The scan waiting for the scanner activity. Only read or written on the UI thread. */
  private class PendingScan(val promise: Promise, val options: ScanOptions)
  private var pendingScan: PendingScan? = null

  /** Background work. Cancelled when React tears the module down. */
  private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
  private val imageProcessor = ImageProcessor(reactContext)
  private val sourceLoader = SourceLoader(reactContext)

  init {
    reactContext.addActivityEventListener(this)
  }

  override fun getName(): String = NAME

  override fun invalidate() {
    scope.cancel()
    reactApplicationContext.removeActivityEventListener(this)
    super.invalidate()
  }

  /* ----------------------------------------------------------------------- */
  /* scanDocuments                                                           */
  /* ----------------------------------------------------------------------- */

  override fun scanDocuments(options: ReadableMap?, promise: Promise) {
    val scanOptions = try {
      ScanOptions(options)
    } catch (e: Exception) {
      promise.reject(ScannerError.ConfigurationError(e.message ?: "Invalid options"))
      return
    }
    UiThreadUtil.runOnUiThread { startScan(scanOptions, promise) }
  }

  private fun startScan(options: ScanOptions, promise: Promise) {
    val activity = reactApplicationContext.currentActivity
    if (activity == null) {
      promise.reject(ScannerError.OperationFailed("No current activity to present the scanner"))
      return
    }
    if (pendingScan != null) {
      promise.reject(ScannerError.OperationFailed("A scan is already in progress"))
      return
    }
    pendingScan = PendingScan(promise, options)

    // Not activity-scoped: an activity-scoped listener is dropped in onStop(), which would
    // leave the promise unsettled if the user leaves the app while Play services loads the scanner.
    GmsDocumentScanning.getClient(scannerOptions(options))
      .getStartScanIntent(activity)
      .addOnSuccessListener { intentSender ->
        if (activity.isFinishing || activity.isDestroyed) {
          settleScan { reject(ScannerError.OperationFailed("The app was closed before the scanner opened")) }
          return@addOnSuccessListener
        }
        try {
          activity.startIntentSenderForResult(intentSender, START_SCAN_REQUEST_CODE, null, 0, 0, 0)
        } catch (e: Exception) {
          Logger.error("Failed to start the scanner activity", e)
          settleScan { reject(ScannerError.OperationFailed("Failed to start the scanner: ${e.javaClass.simpleName}")) }
        }
      }
      .addOnFailureListener { e ->
        Logger.error("Failed to load the scanner", e)
        val unsupported = (e as? MlKitException)?.errorCode == MlKitException.UNSUPPORTED
        settleScan {
          reject(if (unsupported) ScannerError.NotSupported(e.message) else ScannerError.OperationFailed("Failed to load the scanner: ${e.message}"))
        }
      }
  }

  private fun scannerOptions(options: ScanOptions): GmsDocumentScannerOptions {
    val mode = when (options.scannerMode) {
      "base" -> GmsDocumentScannerOptions.SCANNER_MODE_BASE
      "baseWithFilter" -> GmsDocumentScannerOptions.SCANNER_MODE_BASE_WITH_FILTER
      else -> GmsDocumentScannerOptions.SCANNER_MODE_FULL
    }
    return GmsDocumentScannerOptions.Builder()
      .setScannerMode(mode)
      .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG)
      .setGalleryImportAllowed(options.galleryImportAllowed)
      .apply { if (options.maxPageCount > 0) setPageLimit(options.maxPageCount) }
      .build()
  }

  override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
    if (requestCode != START_SCAN_REQUEST_CODE) return
    val scan = pendingScan ?: return
    pendingScan = null

    val result = if (resultCode == Activity.RESULT_OK && data != null) GmsDocumentScanningResult.fromActivityResultIntent(data) else null
    when {
      resultCode == Activity.RESULT_CANCELED -> scan.promise.reject(ScannerError.Canceled())
      resultCode != Activity.RESULT_OK -> scan.promise.reject(ScannerError.OperationFailed("Unexpected scanner result code $resultCode"))
      result == null -> scan.promise.reject(ScannerError.OperationFailed("Scanner returned no result"))
      else -> processScannedPages(result.pages.orEmpty().map { it.imageUri }, scan)
    }
  }

  private fun processScannedPages(pageUris: List<Uri>, scan: PendingScan) {
    Logger.log("Scan returned ${pageUris.size} pages")
    scope.launch {
      runAndSettle(scan.promise) {
        val results = Arguments.createArray()
        pageUris.forEachIndexed { index, uri ->
          val source = withContext(Dispatchers.IO) { sourceLoader.open(uri.toString(), index, maxPdfPages = 1) }
          source.use { processPages(it, sourceIndex = index, scan.options, into = results) }
        }
        results
      }
    }
  }

  /** Runs [block] on the UI thread with the pending scan's promise, then clears it. */
  private fun settleScan(block: Promise.() -> Unit) {
    UiThreadUtil.runOnUiThread {
      val scan = pendingScan ?: return@runOnUiThread
      pendingScan = null
      scan.promise.block()
    }
  }

  override fun onNewIntent(intent: Intent) = Unit

  /* ----------------------------------------------------------------------- */
  /* processDocuments                                                        */
  /* ----------------------------------------------------------------------- */

  /**
   * Processes images and PDFs: one result per image and per PDF page, in input order.
   * Every source is validated before any page is decoded, so an unreadable source
   * fails fast; pages are then decoded and processed one at a time.
   */
  override fun processDocuments(options: ReadableMap?, promise: Promise) {
    val processOptions = try {
      ProcessOptions(options)
    } catch (e: Exception) {
      promise.reject(ScannerError.ConfigurationError(e.message ?: "Invalid options"))
      return
    }
    if (processOptions.images.isEmpty()) {
      promise.reject(ScannerError.ConfigurationError("No images provided to process"))
      return
    }

    scope.launch {
      runAndSettle(promise) {
        val sources = mutableListOf<LoadedSource>()
        try {
          withContext(Dispatchers.IO) {
            processOptions.images.forEachIndexed { index, source ->
              sources.add(sourceLoader.open(source, index, processOptions.maxPdfPages))
            }
          }
          val results = Arguments.createArray()
          sources.forEachIndexed { index, source -> processPages(source, sourceIndex = index, processOptions, into = results) }
          results
        } finally {
          sources.forEach { runCatching { it.close() } }
        }
      }
    }
  }

  /* ----------------------------------------------------------------------- */
  /* Shared                                                                  */
  /* ----------------------------------------------------------------------- */

  /** Decodes, processes and frees each page of a source in turn. */
  private suspend fun processPages(source: LoadedSource, sourceIndex: Int, options: BaseOptions, into: WritableArray) {
    for (pageIndex in 0 until source.pageCount) {
      val page = withContext(Dispatchers.IO) { source.renderPage(pageIndex) }
      try {
        into.pushMap(imageProcessor.process(page, sourceIndex, pageIndex, options))
      } finally {
        page.recycle()
      }
    }
  }

  /**
   * Resolves [promise] with the result of [work], or rejects it with the matching
   * error code. Catches Throwable so even an OutOfMemoryError settles the promise.
   */
  private suspend fun runAndSettle(promise: Promise, work: suspend () -> WritableArray) {
    try {
      promise.resolve(work())
    } catch (e: kotlinx.coroutines.CancellationException) {
      throw e
    } catch (e: ScannerException) {
      Logger.warn("Request rejected: ${e.error.code}")
      promise.reject(e.error)
    } catch (e: Throwable) {
      Logger.error("Processing failed", e)
      promise.reject(ScannerError.OperationFailed(e.message ?: e.javaClass.simpleName))
    }
  }

  companion object {
    const val NAME = "DocumentScanner"
    const val START_SCAN_REQUEST_CODE = 1452
  }
}

/** Rejects with a [ScannerError]'s code and message. */
private fun Promise.reject(error: ScannerError) = reject(error.code, error.message)
