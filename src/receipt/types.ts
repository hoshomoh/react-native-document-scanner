import type { TextBlock, ScanMetadata } from '../NativeDocumentScanner';

/**
 * Order used to read an ambiguous numeric date such as `03/04/2026`, where
 * both the first and second number could be the month.
 */
export enum DateOrder {
  /** Day, month, year (`22.11.2026`). Most of the world. */
  DMY = 'DMY',
  /** Month, day, year (`11/22/2026`). United States. */
  MDY = 'MDY',
  /** Year, month, day (`26/11/22`). Only used for two-digit years — four-digit leading years are always read as Y-M-D. */
  YMD = 'YMD',
}

/** Where on the receipt a parsed field was read from. */
export interface ReceiptFieldSource {
  /** The reconstructed line the value was read from (whitespace collapsed). */
  text: string;
  /** 0-based index of that line in the parser's line list. */
  lineIndex: number;
  /**
   * Indices into the input `blocks` array that make up that line.
   * Empty when the receipt was parsed from plain text.
   */
  blockIndices: number[];
}

/** A single value extracted from a receipt. */
export interface ReceiptField {
  /** The normalised value. The format depends on the field — see {@link ParsedReceipt}. */
  value: string;
  /**
   * Heuristic confidence between 0 and 1. Combines how strongly the line was
   * labelled (e.g. `TOTAL` vs. a bare amount), whether the value had a
   * valid, unambiguous format, and — when blocks are given — the OCR
   * engine's own confidence for the source line.
   */
  confidence: number;
  /** The line(s) the value came from, in reading order. */
  sources: ReceiptFieldSource[];
}

/**
 * Fields extracted from a receipt. Every field is optional: a field is only
 * present when the parser found it on the receipt.
 */
export interface ParsedReceipt {
  /**
   * Amount paid, as a decimal string with `.` as the decimal separator and no
   * thousands separators, e.g. `"46.20"` or `"1234.56"`. Computed purely by
   * string manipulation — never through floating-point numbers — so it can be
   * handed straight to a decimal/money library. Integer amounts (only accepted
   * when a currency is printed next to them) have no fraction, e.g. `"1200"`.
   *
   * **Refunds are negative**: when the labelled total is printed as a negative
   * amount — `-12.00`, `− 12.00`, `-$12.00`, `$-12.00`, `(12.00)`, `12.00-`
   * at the end of the line, or `12.00 CR` — the value starts with `-`
   * (`"-12.00"`). A minus between two amounts (`12,00 - 2,00`) is
   * arithmetic, not a sign.
   */
  total?: ReceiptField;
  /**
   * ISO 4217 currency code (`"EUR"`, `"USD"`, …). Only present when a currency
   * symbol or code is printed on the receipt. A bare `$` is reported as
   * `"USD"` with lower confidence, because Canadian, Australian, Mexican, …
   * receipts print it too.
   */
  currency?: ReceiptField;
  /** Shop name, as printed (usually the most prominent line at the top). */
  merchant?: ReceiptField;
  /** Purchase date as `yyyy-MM-dd`. */
  date?: ReceiptField;
  /** Purchase time as 24-hour `HH:mm`. */
  time?: ReceiptField;
}

/** Options for {@link parseReceipt}. */
export interface ParseReceiptOptions {
  /**
   * How to read ambiguous numeric dates such as `03/04/2026`.
   *
   * Default: `MDY` for US receipts — the date uses `/` or `-` and the
   * receipt either names the currency explicitly (`USD`, `US$`) or prints a
   * bare `$` together with a US address (state + ZIP code) or US phone
   * number. Otherwise `DMY`. A bare `$` alone does not switch to `MDY`.
   * Dates that are only valid in one order (e.g. `11/22/2026`) are always
   * read in that order.
   */
  dateOrder?: DateOrder;
}

/**
 * Input accepted by {@link parseReceipt}: the plain OCR text, or a
 * `ScanResult` (anything with `text` and/or `blocks`). When `blocks` are
 * present they are used — they carry position, size and confidence, which
 * improve the result — otherwise `text` is used. `metadata` is accepted so a
 * `ScanResult` can be passed as-is; the parser does not read it.
 */
export type ReceiptInput =
  | string
  | { text?: string; blocks?: TextBlock[]; metadata?: ScanMetadata };
