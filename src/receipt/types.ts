import type { TextBlock, ScanMetadata } from '../NativeDocumentScanner';

export enum DateOrder {
  DMY = 'DMY',
  MDY = 'MDY',
  /** Only affects two-digit years; a leading four-digit year is always Y-M-D. */
  YMD = 'YMD',
}

export interface ReceiptFieldSource {
  /** The rebuilt line, whitespace collapsed. */
  text: string;
  /** 0-based; blank lines are not counted. */
  lineIndex: number;
  /** Indices into the input `blocks`; empty for plain-text input. */
  blockIndices: number[];
}

export interface ReceiptField {
  value: string;
  /** Heuristic, 0–1, not a probability. */
  confidence: number;
  sources: ReceiptFieldSource[];
}

export interface ParsedReceipt {
  /**
   * Decimal string with `.` and no thousands separators (`"1234.56"`).
   * Integer amounts, accepted only next to a currency, have no fraction
   * (`"1200"`). Refunds are negative (`"-12.00"`).
   */
  total?: ReceiptField;
  /**
   * ISO 4217. Only present when a currency is printed. A bare `$` is `"USD"`
   * with lower confidence, as Canadian, Australian and Mexican receipts print
   * it too.
   */
  currency?: ReceiptField;
  /** Decoration and store numbers stripped. */
  merchant?: ReceiptField;
  /** `yyyy-MM-dd`. */
  date?: ReceiptField;
  /** 24-hour `HH:mm`. */
  time?: ReceiptField;
}

export interface ParseReceiptOptions {
  /**
   * Default: `MDY` when the date uses `/` or `-` and the receipt names `USD`
   * / `US$`, or prints a bare `$` with a US address (state + ZIP) or phone
   * number; otherwise `DMY`. A date valid in only one order is always read
   * that way.
   */
  dateOrder?: DateOrder;
}

/** Usable `blocks` win over `text`; `metadata` is not read. */
export type ReceiptInput =
  | string
  | { text?: string; blocks?: TextBlock[]; metadata?: ScanMetadata };
