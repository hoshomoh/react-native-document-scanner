import { TurboModuleRegistry, type TurboModule } from 'react-native';

export enum FilterType {
  COLOR = 'color',
  GRAYSCALE = 'grayscale',
  MONOCHROME = 'monochrome',
  DENOISE = 'denoise',
  SHARPEN = 'sharpen',
  /** Denoise → sharpen → monochrome. */
  OCR_OPTIMIZED = 'ocrOptimized',
}

export enum FormatType {
  JPG = 'jpg',
  PNG = 'png',
}

export enum Platform {
  IOS = 'ios',
  ANDROID = 'android',
}

export enum OcrEngine {
  /** iOS 26+ with `textVersion` 2. */
  RECOGNIZE_DOCUMENTS_REQUEST = 'RecognizeDocumentsRequest',
  /** iOS: V1, or V2 before iOS 26. */
  VN_RECOGNIZE_TEXT_REQUEST = 'VNRecognizeTextRequest',
  ML_KIT = 'MLKit',
  /** `includeText` was false. */
  NONE = 'none',
}

export enum ScannerMode {
  /** Adds ML image cleaning (stains, fingers) to `BASE_WITH_FILTER`. */
  FULL = 'full',
  /** Adds filters to `BASE`. */
  BASE_WITH_FILTER = 'baseWithFilter',
  /** Crop, rotate and reorder pages only. */
  BASE = 'base',
}

/** Same on iOS and Android. */
export enum ScannerErrorCode {
  CANCELED = 'CANCELED',
  NOT_SUPPORTED = 'NOT_SUPPORTED',
  /** E.g. an empty `images` array. */
  CONFIGURATION_ERROR = 'CONFIGURATION_ERROR',
  /** The message names the failing `images` index. */
  INVALID_SOURCE = 'INVALID_SOURCE',
  /** Includes a second scan while one is open. */
  OPERATION_FAILED = 'OPERATION_FAILED',
}

export enum DetectedDataType {
  /** `value`: ISO 8601 without offset, `2026-11-22` or `2026-11-22T14:32:00`. */
  DATE = 'date',
  /** `value`: decimal string, e.g. `46.20`. */
  MONEY = 'money',
  PHONE_NUMBER = 'phoneNumber',
  EMAIL_ADDRESS = 'emailAddress',
  POSTAL_ADDRESS = 'postalAddress',
  /** `value`: absolute URL. */
  LINK = 'link',
  MEASUREMENT = 'measurement',
  FLIGHT_NUMBER = 'flightNumber',
  TRACKING_NUMBER = 'trackingNumber',
  PAYMENT_IDENTIFIER = 'paymentIdentifier',
  /** A kind from a newer OS that this library does not map yet. */
  OTHER = 'other',
}

/** Coordinates in [0, 1] of the image, origin top-left on both platforms. */
export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TextBlock {
  text: string;
  frame: Frame;
  /** 0–1. */
  confidence?: number;
}

export interface DocumentTableCell {
  text: string;
  /** A spanning cell's first row. */
  row: number;
  /** A spanning cell's first column. */
  column: number;
  rowSpan: number;
  columnSpan: number;
  frame: Frame;
}

export interface DocumentTable {
  frame: Frame;
  rowCount: number;
  columnCount: number;
  /** Row by row; a spanning cell appears once. */
  cells: DocumentTableCell[];
}

export interface DocumentListItem {
  text: string;
  marker: string;
  frame: Frame;
}

export interface DocumentList {
  frame: Frame;
  items: DocumentListItem[];
}

export interface DocumentBarcode {
  /** Absent when the payload is not text. */
  payload?: string;
  /** E.g. `qr`, `ean13`, `code128`, `pdf417`. */
  symbology: string;
  frame: Frame;
}

export interface DetectedData {
  type: DetectedDataType;
  /** As printed on the page. */
  text: string;
  /** Normalized; format per `DetectedDataType`. */
  value?: string;
  /** ISO 4217, for `MONEY`. */
  currency?: string;
  frame: Frame;
}

/**
 * Only present when `includeStructure` is true, `textVersion` is 2 and the
 * device runs iOS 26 or later. Never present on Android.
 */
export interface DocumentStructure {
  title?: string;
  tables: DocumentTable[];
  lists: DocumentList[];
  barcodes: DocumentBarcode[];
  detectedData: DetectedData[];
}

export interface ScanMetadata {
  platform: Platform;
  /** As requested; `ocrEngine` shows what actually ran. */
  textVersion: number;
  filter: FilterType;
  ocrEngine: OcrEngine;
}

/**
 * One page. `processDocuments` returns one result per image and per PDF page,
 * in input order.
 */
export interface ScanResult {
  /**
   * `file://` URI in the app's cache or temporary directory. The app owns the
   * file: move it or delete it.
   */
  uri: string;
  /** `image/jpeg` or `image/png`. */
  mimeType: string;
  /** Bytes. */
  size: number;
  /** Pixels. */
  width: number;
  /** Pixels. */
  height: number;
  /** Index into `images`; for `scanDocuments`, the page number. */
  sourceIndex: number;
  /** 0-based page number within the source: the PDF page, otherwise 0. */
  pageIndex: number;
  base64?: string;
  text?: string;
  blocks?: TextBlock[];
  structure?: DocumentStructure;
  metadata: ScanMetadata;
}

/*
 * ScanOptions and ProcessOptions repeat their shared fields because Codegen
 * only generates struct fields declared directly on an interface. Shared
 * fields are documented on ScanOptions.
 */

export interface ScanOptions {
  /**
   * 1–100; 0 or absent = all. iOS keeps the first N pages (VisionKit has no
   * limit option); Android passes it to ML Kit's page limit.
   */
  maxPageCount?: number;
  /** Android only. Default `ScannerMode.FULL`. */
  scannerMode?: ScannerMode;
  /** Android only. Default true. */
  galleryImportAllowed?: boolean;
  /** Default false. */
  includeText?: boolean;
  /** 0.1–1.0 (lower values are raised to 0.1). Default 1.0. */
  quality?: number;
  /** Default `FormatType.JPG`. */
  format?: FormatType;
  /** Applied to the saved file and before OCR. Default `FilterType.COLOR` (none). */
  filter?: FilterType;
  /** Default false. */
  includeBase64?: boolean;
  /** 1 = raw platform output, 2 = layout-preserving. Default 2. */
  textVersion?: number;
  /**
   * iOS only. BCP 47, in priority order; `'de'` matches `de-DE`. Turns off
   * automatic language detection. An unsupported language rejects with
   * `CONFIGURATION_ERROR`. Android reads all Latin-script languages.
   */
  recognitionLanguages?: string[];
  /** iOS only. Vision ignores them unless `languageCorrection` is on. */
  customWords?: string[];
  /**
   * iOS only. Default: on for V1, off for V2 (correction can merge receipt
   * columns and alter numbers).
   */
  languageCorrection?: boolean;
  /** iOS 26+ only. Default false. */
  includeStructure?: boolean;
}

export interface ProcessOptions {
  /**
   * Each source can be:
   * - A `file://` URI, or an absolute path to an existing file — an image or a PDF.
   * - Android: a `content://` or `android.resource://` URI.
   * - A base64 data URI (`data:image/jpeg;base64,…`, `data:application/pdf;base64,…`)
   *   or a raw base64 string.
   *
   * Rejected with `INVALID_SOURCE`: remote URLs and any other URI scheme
   * (nothing is downloaded), and iOS Photos `ph://` identifiers (pass the
   * `file://` URI your picker returns). PDFs are detected from their content,
   * not the extension.
   */
  images: string[];
  /** Pages rendered from each PDF, 1–100. 0 or absent = all pages (up to 100). */
  maxPageCount?: number;
  /** Default true. */
  includeText?: boolean;
  quality?: number;
  format?: FormatType;
  filter?: FilterType;
  includeBase64?: boolean;
  textVersion?: number;
  recognitionLanguages?: string[];
  customWords?: string[];
  languageCorrection?: boolean;
  includeStructure?: boolean;
}

export interface Spec extends TurboModule {
  scanDocuments(options?: ScanOptions): Promise<ScanResult[]>;

  processDocuments(options: ProcessOptions): Promise<ScanResult[]>;
}

export default TurboModuleRegistry.getEnforcing<Spec>('DocumentScanner');
