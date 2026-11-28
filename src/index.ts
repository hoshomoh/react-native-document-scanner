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

export const Filter = {
  COLOR: FilterType.COLOR,
  GRAYSCALE: FilterType.GRAYSCALE,
  MONOCHROME: FilterType.MONOCHROME,
  DENOISE: FilterType.DENOISE,
  SHARPEN: FilterType.SHARPEN,
  /** Denoise → sharpen → monochrome. */
  OCR_OPTIMIZED: FilterType.OCR_OPTIMIZED,
} as const;

export const Format = {
  JPG: FormatType.JPG,
  PNG: FormatType.PNG,
} as const;

/**
 * VisionKit on iOS, ML Kit on Android. Rejects with
 * `ScannerErrorCode.CANCELED` when the user closes the scanner.
 */
export function scanDocuments(options?: ScanOptions): Promise<ScanResult[]> {
  // Always pass an object: Codegen turns an undefined options argument into a
  // null C++ reference on iOS, which crashes when the native side reads it.
  return DocumentScanner.scanDocuments(options ?? {});
}

/** Resolves one result per image and per PDF page, in input order. */
export function processDocuments(
  options: ProcessOptions
): Promise<ScanResult[]> {
  // Same null-reference hazard as scanDocuments; the native side rejects
  // an empty `images` array with CONFIGURATION_ERROR.
  return DocumentScanner.processDocuments(options ?? { images: [] });
}

export interface ScannerError extends Error {
  code: ScannerErrorCode;
}

export function isScannerError(
  error: unknown,
  code?: ScannerErrorCode
): error is ScannerError {
  if (!(error instanceof Error) || !('code' in error)) {
    return false;
  }
  const actual = (error as { code: unknown }).code;
  const known = Object.values(ScannerErrorCode) as unknown[];
  return code === undefined ? known.includes(actual) : actual === code;
}

/**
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
