import DocumentScanner, {
  type ScanOptions,
  type ScanResult,
  type ScanMetadata,
  type TextBlock,
  type ProcessOptions,
  type Frame,
  type DocumentStructure,
  type DocumentTable,
  type DocumentTableCell,
  type DocumentList,
  type DocumentListItem,
  type DocumentBarcode,
  type DetectedData,
  FilterType,
  FormatType,
  Platform,
  OcrEngine,
  ScannerMode,
  ScannerErrorCode,
  DetectedDataType,
} from './NativeDocumentScanner';

/**
 * Available image filters.
 * Use these constants instead of raw strings for type safety.
 */
export const Filter = {
  /** No filter (original colors) */
  COLOR: FilterType.COLOR,
  /** Desaturated image */
  GRAYSCALE: FilterType.GRAYSCALE,
  /** High-contrast black & white */
  MONOCHROME: FilterType.MONOCHROME,
  /** Noise reduction (for noisy photos) */
  DENOISE: FilterType.DENOISE,
  /** Edge enhancement (for blurry text) */
  SHARPEN: FilterType.SHARPEN,
  /** Full OCR pipeline: denoise → sharpen → monochrome */
  OCR_OPTIMIZED: FilterType.OCR_OPTIMIZED,
} as const;

/**
 * Available output formats.
 */
export const Format = {
  /** JPEG format (smaller file size) */
  JPG: FormatType.JPG,
  /** PNG format (lossless) */
  PNG: FormatType.PNG,
} as const;

/**
 * Opens the system document scanner (VisionKit on iOS, ML Kit on Android).
 *
 * Resolves one `ScanResult` per page. Rejects with `error.code ===
 * ScannerErrorCode.CANCELED` when the user closes the scanner — use
 * `isCancelError` to tell that apart from real failures.
 */
export function scanDocuments(options?: ScanOptions): Promise<ScanResult[]> {
  // Always pass an object: Codegen turns an undefined options argument into a
  // null C++ reference on iOS, which crashes when the native side reads it.
  return DocumentScanner.scanDocuments(options ?? {});
}

/**
 * Processes existing images and PDFs (gallery photos, picked files, data URIs)
 * through the same pipeline as scanned pages. Resolves one result per image
 * and one per PDF page, in input order.
 */
export function processDocuments(
  options: ProcessOptions
): Promise<ScanResult[]> {
  // Same null-reference hazard as scanDocuments; the native side rejects
  // an empty `images` array with CONFIGURATION_ERROR.
  return DocumentScanner.processDocuments(options ?? { images: [] });
}

/** Error shape of a rejected `scanDocuments` / `processDocuments` promise. */
export interface ScannerError extends Error {
  code: ScannerErrorCode;
}

/** True when `error` is a rejection from this module with the given code. */
export function isScannerError(
  error: unknown,
  code?: ScannerErrorCode
): error is ScannerError {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return false;
  }
  const actual = (error as { code: unknown }).code;
  const known = Object.values(ScannerErrorCode) as unknown[];
  return code === undefined ? known.includes(actual) : actual === code;
}

/**
 * True when the user closed the scanner without saving.
 *
 * @example
 * try {
 *   const pages = await scanDocuments();
 * } catch (e) {
 *   if (isCancelError(e)) return; // user backed out — not an error
 *   throw e;
 * }
 */
export function isCancelError(error: unknown): error is ScannerError {
  return isScannerError(error, ScannerErrorCode.CANCELED);
}

export { reconstructText } from './textReconstructor';
export type { ReconstructOptions } from './textReconstructor';

export { parseReceipt, DateOrder } from './receipt';
export type {
  ParsedReceipt,
  ReceiptField,
  ReceiptFieldSource,
  ParseReceiptOptions,
  ReceiptInput,
} from './receipt';

export type {
  ScanOptions,
  ScanResult,
  ScanMetadata,
  TextBlock,
  ProcessOptions,
  Frame,
  DocumentStructure,
  DocumentTable,
  DocumentTableCell,
  DocumentList,
  DocumentListItem,
  DocumentBarcode,
  DetectedData,
};
export {
  FilterType,
  FormatType,
  Platform,
  OcrEngine,
  ScannerMode,
  ScannerErrorCode,
  DetectedDataType,
};
