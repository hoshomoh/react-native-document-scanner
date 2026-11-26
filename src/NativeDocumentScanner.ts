import { TurboModuleRegistry, type TurboModule } from 'react-native';

/*
 * Codegen note: string-literal unions are not allowed in this file (React Native
 * Codegen rejects them), so every closed set of strings is a string enum.
 * Option interfaces list their fields explicitly instead of using `extends`,
 * because Codegen only generates struct fields declared directly on an interface.
 */

/** Available image filters for post-processing. */
export enum FilterType {
  /** No filter (original colors). Default. */
  COLOR = 'color',
  /** Desaturates the image. */
  GRAYSCALE = 'grayscale',
  /** High-contrast black & white (best for OCR). */
  MONOCHROME = 'monochrome',
  /** Reduces image noise (improves OCR on noisy photos). */
  DENOISE = 'denoise',
  /** Enhances edge clarity (improves OCR on blurry text). */
  SHARPEN = 'sharpen',
  /** Full pipeline: denoise → sharpen → monochrome (best OCR accuracy). */
  OCR_OPTIMIZED = 'ocrOptimized',
}

/** Available output image formats. */
export enum FormatType {
  /** JPEG format (smaller file size). Default. */
  JPG = 'jpg',
  /** PNG format (lossless). */
  PNG = 'png',
}

/** Platform that generated a ScanResult. */
export enum Platform {
  IOS = 'ios',
  ANDROID = 'android',
}

/** OCR engine used to produce a ScanResult. */
export enum OcrEngine {
  /** iOS 26+ native document understanding (V2). */
  RECOGNIZE_DOCUMENTS_REQUEST = 'RecognizeDocumentsRequest',
  /** Apple Vision text request (V1 or V2 on iOS < 26). */
  VN_RECOGNIZE_TEXT_REQUEST = 'VNRecognizeTextRequest',
  /** Android ML Kit Text Recognition (V1 or V2). */
  ML_KIT = 'MLKit',
  /** OCR was not performed (`includeText` was false). */
  NONE = 'none',
}

/**
 * Android ML Kit document scanner UI mode. Ignored on iOS, where VisionKit's
 * document camera has a single mode.
 */
export enum ScannerMode {
  /** Full flow: capture, crop, filters, ML-powered cleanup (stain/finger removal). Default. */
  FULL = 'full',
  /** Capture, crop and filters, without ML-powered image cleanup. */
  BASE_WITH_FILTER = 'baseWithFilter',
  /** Capture and crop only. */
  BASE = 'base',
}

/**
 * Error codes used when a promise from this module rejects. Read it from
 * `error.code`. The same codes are used on iOS and Android.
 */
export enum ScannerErrorCode {
  /** The user closed the scanner without saving. */
  CANCELED = 'CANCELED',
  /** The device or OS cannot run the document scanner (e.g. the iOS Simulator). */
  NOT_SUPPORTED = 'NOT_SUPPORTED',
  /** The options were invalid (e.g. an empty `images` array). */
  CONFIGURATION_ERROR = 'CONFIGURATION_ERROR',
  /** A source in `processDocuments({ images })` could not be read. The message names its index. */
  INVALID_SOURCE = 'INVALID_SOURCE',
  /** Anything else that failed at runtime (including a second scan while one is open). */
  OPERATION_FAILED = 'OPERATION_FAILED',
}

/** Kind of value found by the iOS 26+ data detector. */
export enum DetectedDataType {
  /** A date or date-time. `value` is ISO 8601 (`2026-11-22` or `2026-11-22T14:32:00`). */
  DATE = 'date',
  /** An amount of money. `value` is a decimal string (`46.20`), `currency` the ISO 4217 code. */
  MONEY = 'money',
  PHONE_NUMBER = 'phoneNumber',
  EMAIL_ADDRESS = 'emailAddress',
  POSTAL_ADDRESS = 'postalAddress',
  /** A URL. `value` is the absolute URL. */
  LINK = 'link',
  MEASUREMENT = 'measurement',
  FLIGHT_NUMBER = 'flightNumber',
  TRACKING_NUMBER = 'trackingNumber',
  PAYMENT_IDENTIFIER = 'paymentIdentifier',
  /** A kind added by a newer OS that this version of the library does not map yet. */
  OTHER = 'other',
}

/**
 * A normalized rectangle. Coordinates are in [0, 1] relative to the image,
 * with (0, 0) at the top-left on both platforms.
 */
export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Represents a discrete block of text recognized by the OCR engine.
 * Useful for mapping text to specific regions on the image.
 */
export interface TextBlock {
  /** The text content within the block. */
  text: string;
  /** The normalized bounding box of the text (top-left origin). */
  frame: Frame;
  /**
   * OCR confidence score (0.0 to 1.0).
   * Higher values indicate more reliable recognition.
   * Useful for LLM post-processing to weight or filter results.
   */
  confidence?: number;
}

/** One cell of a table detected on the page (iOS 26+). */
export interface DocumentTableCell {
  text: string;
  /** 0-based row of the cell's top-left corner. */
  row: number;
  /** 0-based column of the cell's top-left corner. */
  column: number;
  /** Number of rows the cell spans (1 for a normal cell). */
  rowSpan: number;
  /** Number of columns the cell spans (1 for a normal cell). */
  columnSpan: number;
  frame: Frame;
}

/** A table detected on the page (iOS 26+). Receipts' item lists are often detected as tables. */
export interface DocumentTable {
  frame: Frame;
  rowCount: number;
  columnCount: number;
  /** Cells in reading order (row by row). A spanning cell appears once. */
  cells: DocumentTableCell[];
}

/** One item of a list detected on the page (iOS 26+). */
export interface DocumentListItem {
  /** The item's text without its marker. */
  text: string;
  /** The marker as printed, e.g. `•`, `-`, `1.`, `a)`. Empty when none. */
  marker: string;
  frame: Frame;
}

/** A bulleted or numbered list detected on the page (iOS 26+). */
export interface DocumentList {
  frame: Frame;
  items: DocumentListItem[];
}

/** A barcode or QR code detected on the page (iOS 26+). */
export interface DocumentBarcode {
  /** Decoded payload, when it is text. */
  payload?: string;
  /** Vision symbology name, e.g. `qr`, `ean13`, `code128`, `pdf417`. */
  symbology: string;
  frame: Frame;
}

/** A semantic value found in the page text by the data detector (iOS 26+). */
export interface DetectedData {
  type: DetectedDataType;
  /** The matched text as printed on the page. */
  text: string;
  /** Normalized value — see `DetectedDataType` for the format of each type. */
  value?: string;
  /** ISO 4217 code for `MONEY` matches. */
  currency?: string;
  frame: Frame;
}

/**
 * Document structure from iOS 26+ `RecognizeDocumentsRequest`.
 * Only present when `includeStructure` is true, `textVersion` is 2 and the
 * device runs iOS 26 or later. Never present on Android.
 */
export interface DocumentStructure {
  /** The document's title, when Vision detects one. */
  title?: string;
  tables: DocumentTable[];
  lists: DocumentList[];
  barcodes: DocumentBarcode[];
  detectedData: DetectedData[];
}

/**
 * Describes the OCR engine and configuration used to produce a ScanResult.
 * Pass the parent `ScanResult` directly to `reconstructText` — it reads
 * `metadata` internally to select the right reconstruction strategy.
 */
export interface ScanMetadata {
  /** Platform that generated this result. */
  platform: Platform;
  /** OCR engine version that was requested (1 = Raw, 2 = Heuristic). */
  textVersion: number;
  /** Image filter applied before OCR. */
  filter: FilterType;
  /** The specific OCR engine used. */
  ocrEngine: OcrEngine;
}

/**
 * The result for a single page.
 *
 * `scanDocuments` returns one result per scanned page. `processDocuments`
 * returns one result per image, and one result per page for each PDF, in
 * input order — use `sourceIndex` and `pageIndex` to map back.
 */
export interface ScanResult {
  /** The local file URI of the processed page image (e.g., file:///...). */
  uri?: string;
  /** MIME type of the file at `uri`: `image/jpeg` or `image/png`. */
  mimeType?: string;
  /** Size of the file at `uri`, in bytes. */
  size?: number;
  /** Width of the page image, in pixels. */
  width?: number;
  /** Height of the page image, in pixels. */
  height?: number;
  /** Index of the source in `processDocuments({ images })`, or of the scanned page. */
  sourceIndex?: number;
  /** 0-based page number within the source: the PDF page, otherwise 0. */
  pageIndex?: number;
  /** The Base64 encoded string of the image (if requested). */
  base64?: string;
  /** The full text extracted from the page, preserving layout. */
  text?: string;
  /** Array of structured text blocks with metadata. */
  blocks?: TextBlock[];
  /** iOS 26+ document structure (if requested with `includeStructure`). */
  structure?: DocumentStructure;
  /** Configuration and engine metadata for this result. */
  metadata?: ScanMetadata;
}

/**
 * Base configuration options shared by scan and process operations.
 * (Documentation only — see the Codegen note at the top of the file.)
 */
export interface BaseOptions {
  /** Compression quality (0.0 to 1.0) for JPEG. Default is 1.0. */
  quality?: number;
  /** Output image format. Use the `Format` constant for type-safe values. Default is 'jpg'. */
  format?: FormatType;
  /**
   * Post-processing filter to apply.
   * - `color`: No filter (default).
   * - `grayscale`: Desaturates the image.
   * - `monochrome`: High-contrast black & white (best for OCR).
   * - `denoise`: Reduces image noise (improves OCR on noisy photos).
   * - `sharpen`: Enhances edge clarity (improves OCR on blurry text).
   * - `ocrOptimized`: Full pipeline: denoise → sharpen → monochrome (best accuracy).
   */
  filter?: FilterType;
  /** Whether to include the base64 string in the result. Default is false. */
  includeBase64?: boolean;
  /** Whether to perform OCR and include text/blocks. */
  includeText?: boolean;
  /**
   * Version of the text recognizer to use.
   * - 1: Raw output (standard Vision/ML Kit behavior).
   * - 2: Heuristic enhanced (Adaptive Clustering for layout preservation). Default.
   */
  textVersion?: number;
  /**
   * iOS only. BCP 47 languages to recognize, in priority order (e.g. `['de-DE', 'en-US']`).
   * Turns off automatic language detection. Android's bundled model reads all
   * Latin-script languages and ignores this.
   */
  recognitionLanguages?: string[];
  /**
   * iOS only. Extra words (shop names, product codes) to prefer during recognition.
   * Apple applies them only when language correction is on — see `languageCorrection`.
   */
  customWords?: string[];
  /**
   * iOS only. Overrides Vision's language correction. Default: on for V1,
   * off for V2 (correction can merge columns and alter numbers).
   */
  languageCorrection?: boolean;
  /** iOS 26+ only. Adds `structure` (tables, lists, barcodes, detected data) to each result. Default false. */
  includeStructure?: boolean;
}

/** Configuration options for the Document Scanner. */
export interface ScanOptions {
  /**
   * Maximum number of pages to scan. 0 = unlimited. Android passes it to ML Kit's
   * page limit; iOS keeps the first N pages (VisionKit has no limit option).
   */
  maxPageCount?: number;
  /** Android only. ML Kit scanner UI mode. Default `ScannerMode.FULL`. */
  scannerMode?: ScannerMode;
  /** Android only. Lets the user import a photo from the gallery inside the scanner. Default true. */
  galleryImportAllowed?: boolean;
  /** Compression quality (0.0 to 1.0) for JPEG. Default is 1.0. */
  quality?: number;
  /** Output image format. Default is FormatType.JPG. */
  format?: FormatType;
  /** Post-processing filter. Default is FilterType.COLOR. */
  filter?: FilterType;
  /** Whether to include the base64 string in the result. Default is false. */
  includeBase64?: boolean;
  /** Whether to perform OCR and include text/blocks. Default false. */
  includeText?: boolean;
  /** Version of the text recognizer to use (1 = Raw, 2 = Heuristic). Default 2. */
  textVersion?: number;
  /** iOS only. See `BaseOptions.recognitionLanguages`. */
  recognitionLanguages?: string[];
  /** iOS only. See `BaseOptions.customWords`. */
  customWords?: string[];
  /** iOS only. See `BaseOptions.languageCorrection`. */
  languageCorrection?: boolean;
  /** iOS 26+ only. See `BaseOptions.includeStructure`. */
  includeStructure?: boolean;
}

/** Configuration options for processing existing images and PDFs. */
export interface ProcessOptions {
  /**
   * Sources to process, in order. Each can be:
   * - A file URI (`file:///…`) or absolute path — an image or a PDF.
   * - Android: a `content://` URI (system photo picker, document picker,
   *   MediaStore) or `android.resource://` URI.
   * - A data URI (`data:image/jpeg;base64,…`, `data:application/pdf;base64,…`)
   *   or a raw base64 string.
   *
   * iOS Photos `ph://` identifiers are not accepted: pickers such as
   * expo-image-picker and react-native-image-picker return a copied `file://`
   * URI — pass that. PDFs are detected from their content, not the extension.
   */
  images: string[];
  /** Maximum pages rendered from each PDF source (1–100). Default 100. */
  maxPageCount?: number;
  /** Compression quality (0.0 to 1.0) for JPEG. Default is 1.0. */
  quality?: number;
  /** Output image format. Default is FormatType.JPG. */
  format?: FormatType;
  /** Post-processing filter. Default is FilterType.COLOR. */
  filter?: FilterType;
  /** Whether to include the base64 string in the result. Default is false. */
  includeBase64?: boolean;
  /** Whether to perform OCR and include text/blocks. Default true. */
  includeText?: boolean;
  /** Version of the text recognizer to use (1 = Raw, 2 = Heuristic). Default 2. */
  textVersion?: number;
  /** iOS only. See `BaseOptions.recognitionLanguages`. */
  recognitionLanguages?: string[];
  /** iOS only. See `BaseOptions.customWords`. */
  customWords?: string[];
  /** iOS only. See `BaseOptions.languageCorrection`. */
  languageCorrection?: boolean;
  /** iOS 26+ only. See `BaseOptions.includeStructure`. */
  includeStructure?: boolean;
}

/**
 * TurboModule Specification for the Document Scanner.
 */
export interface Spec extends TurboModule {
  /**
   * Opens the native document scanner UI.
   * @param options Configuration options.
   * @returns A Promise resolving to one ScanResult per page. Rejects with
   * `ScannerErrorCode.CANCELED` when the user closes the scanner.
   */
  scanDocuments(options?: ScanOptions): Promise<ScanResult[]>;

  /**
   * Processes existing images and PDFs without opening the camera UI.
   * @param options Configuration including the sources.
   * @returns A Promise resolving to one ScanResult per image / PDF page.
   */
  processDocuments(options: ProcessOptions): Promise<ScanResult[]>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('DocumentScanner');
