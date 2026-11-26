import type { TextBlock, ScanMetadata } from './NativeDocumentScanner';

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
   */
  total?: ReceiptField;
  /** ISO 4217 currency code (`"EUR"`, `"USD"`, …). Only present when a currency symbol or code is printed on the receipt. */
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
   * Default: `MDY` when the receipt's currency resolved to USD and the date
   * uses `/` or `-`, otherwise `DMY`. Dates that are only valid in one order
   * (e.g. `11/22/2026`) are always read in that order.
   */
  dateOrder?: DateOrder;
}

/**
 * Input accepted by {@link parseReceipt}: the plain OCR text, or a
 * `ScanResult` (anything with `text` and/or `blocks`). When `blocks` are
 * present they are used — they carry position, size and confidence, which
 * improve the result — otherwise `text` is used.
 */
export type ReceiptInput =
  | string
  | { text?: string; blocks?: TextBlock[]; metadata?: ScanMetadata };

// ─── Internal types ──────────────────────────────────────────────────────────

interface Line {
  /** Display text, whitespace collapsed. */
  text: string;
  /** Uppercase, diacritics stripped — for keyword matching. */
  norm: string;
  index: number;
  blockIndices: number[];
  /** Mean OCR confidence of the line's blocks, when known. */
  ocrConfidence?: number;
  /** Line height (normalised), when built from blocks. */
  height?: number;
  /** Top of the line (normalised), when built from blocks. */
  top?: number;
}

interface Amount {
  /** Normalised decimal string, without sign. */
  value: string;
  negative: boolean;
  hasDecimals: boolean;
  /** Currency printed directly next to the amount. */
  currency?: string;
}

interface CurrencyHit {
  code: string;
  lineIndex: number;
  /** True for unambiguous symbols/codes (€, EUR); false for weaker guesses (bare `N` prefix). */
  strong: boolean;
}

// ─── Public entry point ──────────────────────────────────────────────────────

/**
 * Extracts the total, currency, merchant, date and time from a receipt's OCR
 * output. Pure function — no native code, no network — so it can be unit
 * tested anywhere and run on text from any OCR engine.
 *
 * Understands receipts in English, German, Spanish, French and Turkish:
 * - **Total**: picks the amount labelled `TOTAL`, `SUMME`, `ZU ZAHLEN`,
 *   `TOTAL À PAYER`, `IMPORTE`, `TOPLAM`, … (on the same line or the next),
 *   and ignores subtotal, tax, change, tip, tendered-cash and discount
 *   lines. Falls back to the largest amount on the receipt, with low
 *   confidence, when no total label is found.
 * - **Amounts**: `46,20`, `46.20`, `1.234,56`, `1,234.56`, `1 234,56`,
 *   `1'234.56`, with currency symbols/codes before or after.
 * - **Dates**: `22.11.2026`, `22/11/2026`, `2026-11-22`, `22.11.26`,
 *   `Nov 22, 2026`, `22. November 2026`, `22 Kasım 2026`, …; dates labelled
 *   `Datum`/`Date`/`Fecha`/`Tarih` win, and refund/expiry dates are avoided.
 * - **Times**: `14:32`, `14:32:05`, `2:32 PM`, `14.32 Uhr`, `20h15`.
 *
 * @param input   OCR text, or a `ScanResult` from `scanDocuments` / `processDocuments`.
 * @param options See {@link ParseReceiptOptions}.
 * @returns The fields that were found. Missing fields are omitted.
 *
 * @example
 * const [page] = await scanDocuments({ includeText: true });
 * const receipt = parseReceipt(page);
 * if (receipt.total && receipt.total.confidence > 0.6) {
 *   form.setAmount(receipt.total.value); // "46.20"
 * }
 */
export function parseReceipt(
  input: ReceiptInput,
  options: ParseReceiptOptions = {}
): ParsedReceipt {
  const lines = buildLines(input);
  const result: ParsedReceipt = {};
  if (lines.length === 0) {
    return result;
  }

  const amountsByLine = lines.map((l) => findAmounts(l.text));

  const totalPick = findTotal(lines, amountsByLine);
  if (totalPick) {
    result.total = totalPick.field;
  }

  const currency = findCurrency(lines, amountsByLine, totalPick?.lineIndices);
  if (currency) {
    result.currency = currency;
  }

  const merchant = findMerchant(lines, amountsByLine);
  if (merchant) {
    result.merchant = merchant;
  }

  const datePick = findDate(lines, options.dateOrder, currency?.value);
  if (datePick) {
    result.date = datePick.field;
  }

  const time = findTime(lines, datePick?.lineIndex);
  if (time) {
    result.time = time;
  }

  return result;
}

// ─── Line building ───────────────────────────────────────────────────────────

function normalize(s: string): string {
  // Length-preserving: positions found in the normalised string are reused
  // on the original. `ß` would otherwise upper-case to the two letters `SS`.
  return s
    .replace(/ß/g, 'ẞ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

function collapse(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

function makeLine(
  text: string,
  index: number,
  blockIndices: number[] = [],
  extra: Partial<Line> = {}
): Line {
  const t = collapse(text);
  return { text: t, norm: normalize(t), index, blockIndices, ...extra };
}

interface Piece {
  text: string;
  blockIndex: number;
  x: number;
  y: number;
  w: number;
  h: number;
  confidence?: number;
}

function buildLines(input: ReceiptInput): Line[] {
  if (typeof input === 'string') {
    return linesFromText(input);
  }
  const blocks = input.blocks ?? [];
  if (blocks.length > 0) {
    const fromBlocks = linesFromBlocks(blocks);
    if (fromBlocks.length > 0) {
      return fromBlocks;
    }
  }
  return linesFromText(input.text ?? '');
}

function linesFromText(text: string): Line[] {
  const out: Line[] = [];
  for (const raw of text.split(/\r?\n/)) {
    if (raw.trim().length === 0) {
      continue;
    }
    out.push(makeLine(raw, out.length));
  }
  return out;
}

/**
 * Groups blocks into visual rows. Multi-line blocks (iOS 26 paragraphs) are
 * split into one piece per text line, dividing the frame height evenly.
 */
function linesFromBlocks(blocks: TextBlock[]): Line[] {
  const pieces: Piece[] = [];
  blocks.forEach((b, blockIndex) => {
    if (!b || typeof b.text !== 'string' || !b.frame) {
      return;
    }
    const parts = b.text.split(/\r?\n/).filter((p) => p.trim().length > 0);
    if (parts.length === 0) {
      return;
    }
    const h = b.frame.height / parts.length;
    parts.forEach((p, i) => {
      pieces.push({
        text: p,
        blockIndex,
        x: b.frame.x,
        y: b.frame.y + i * h,
        w: b.frame.width,
        h,
        confidence: b.confidence,
      });
    });
  });

  pieces.sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2));

  interface Row {
    pieces: Piece[];
    cy: number;
    h: number;
  }
  const rows: Row[] = [];
  for (const p of pieces) {
    const cy = p.y + p.h / 2;
    let target: Row | undefined;
    // Only the last few rows can still be on the same visual line.
    for (let i = rows.length - 1; i >= 0 && i >= rows.length - 4; i--) {
      const row = rows[i]!;
      const threshold = 0.5 * Math.min(p.h, row.h);
      if (Math.abs(cy - row.cy) > threshold) {
        continue;
      }
      // Pieces of one row sit side by side; a large horizontal overlap means
      // stacked lines. OCR boxes often touch or overlap slightly, so allow
      // up to 30% of the narrower box.
      const overlapsHorizontally = row.pieces.some((q) => {
        const overlap = Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x);
        return overlap > 0.3 * Math.min(p.w, q.w);
      });
      if (!overlapsHorizontally) {
        target = row;
        break;
      }
    }
    if (target) {
      target.pieces.push(p);
      const n = target.pieces.length;
      target.cy = (target.cy * (n - 1) + cy) / n;
      target.h = (target.h * (n - 1) + p.h) / n;
    } else {
      rows.push({ pieces: [p], cy, h: p.h });
    }
  }

  rows.sort((a, b) => a.cy - b.cy);
  return rows.map((row, index) => {
    const ordered = [...row.pieces].sort((a, b) => a.x - b.x);
    const confs = ordered
      .map((p) => p.confidence)
      .filter((c): c is number => typeof c === 'number');
    const blockIndices: number[] = [];
    for (const p of ordered) {
      if (!blockIndices.includes(p.blockIndex)) {
        blockIndices.push(p.blockIndex);
      }
    }
    return makeLine(ordered.map((p) => p.text).join(' '), index, blockIndices, {
      ocrConfidence:
        confs.length > 0
          ? confs.reduce((s, c) => s + c, 0) / confs.length
          : undefined,
      height: Math.max(...ordered.map((p) => p.h)),
      top: Math.min(...ordered.map((p) => p.y)),
    });
  });
}

function source(line: Line): ReceiptFieldSource {
  return {
    text: line.text,
    lineIndex: line.index,
    blockIndices: line.blockIndices,
  };
}

/** Softly scales a heuristic confidence by the OCR confidence of the lines. */
function withOcr(confidence: number, lines: Line[]): number {
  const confs = lines
    .map((l) => l.ocrConfidence)
    .filter((c): c is number => typeof c === 'number');
  const factor =
    confs.length > 0
      ? 0.8 + 0.2 * (confs.reduce((s, c) => s + c, 0) / confs.length)
      : 1;
  return round2(Math.max(0, Math.min(1, confidence * factor)));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// ─── Dates & times (also used to mask them before amount parsing) ────────────

const MONTHS: Record<string, number> = {};
(
  [
    // English
    [1, 'JANUARY JAN'],
    [2, 'FEBRUARY FEB'],
    [3, 'MARCH MAR'],
    [4, 'APRIL APR'],
    [5, 'MAY'],
    [6, 'JUNE JUN'],
    [7, 'JULY JUL'],
    [8, 'AUGUST AUG'],
    [9, 'SEPTEMBER SEPT SEP'],
    [10, 'OCTOBER OCT'],
    [11, 'NOVEMBER NOV'],
    [12, 'DECEMBER DEC'],
    // German
    [1, 'JANUAR JAN'],
    [2, 'FEBRUAR'],
    [3, 'MARZ MAERZ MRZ'],
    [5, 'MAI'],
    [6, 'JUNI'],
    [7, 'JULI'],
    [10, 'OKTOBER OKT'],
    [12, 'DEZEMBER DEZ'],
    // French
    [1, 'JANVIER JANV'],
    [2, 'FEVRIER FEVR FEV'],
    [3, 'MARS'],
    [4, 'AVRIL AVR'],
    [6, 'JUIN'],
    [7, 'JUILLET JUIL'],
    [8, 'AOUT'],
    [9, 'SEPTEMBRE'],
    [10, 'OCTOBRE'],
    [11, 'NOVEMBRE'],
    [12, 'DECEMBRE'],
    // Spanish
    [1, 'ENERO ENE'],
    [2, 'FEBRERO'],
    [3, 'MARZO'],
    [4, 'ABRIL ABR'],
    [5, 'MAYO'],
    [6, 'JUNIO'],
    [7, 'JULIO'],
    [8, 'AGOSTO AGO'],
    [9, 'SEPTIEMBRE SETIEMBRE SET'],
    [10, 'OCTUBRE'],
    [11, 'NOVIEMBRE'],
    [12, 'DICIEMBRE DIC'],
    // Turkish (normalised: Ş→S, ı→I, ğ→G, ü→U)
    [1, 'OCAK'],
    [2, 'SUBAT'],
    [3, 'MART'],
    [4, 'NISAN'],
    [5, 'MAYIS'],
    [6, 'HAZIRAN'],
    [7, 'TEMMUZ'],
    [8, 'AGUSTOS'],
    [9, 'EYLUL'],
    [10, 'EKIM'],
    [11, 'KASIM'],
    [12, 'ARALIK'],
  ] as const
).forEach(([month, names]) => {
  for (const name of names.split(' ')) {
    MONTHS[name] = month;
  }
});

const MONTH_ALT = Object.keys(MONTHS)
  .sort((a, b) => b.length - a.length)
  .join('|');

/** `22.11.2026`, `22. 11. 2026`, `22/11/26`, `11-22-2026`. */
const NUMERIC_DATE_RE =
  /(?<![\d.,/-])(\d{1,2})( ?[./-] ?)(\d{1,2})\2(\d{4}|\d{2})(?![\d]|[.,]\d)/g;
/** `2026-11-22`, `2026/11/22`, `2026.11.22`. */
const ISO_DATE_RE = /(?<![\d.,/-])(\d{4})([./-])(\d{1,2})\2(\d{1,2})(?!\d)/g;
/** `22 Nov 2026`, `22. November 2026`, `22 de noviembre de 2026`, `22-Nov-26`. */
const DAY_MONTH_RE = new RegExp(
  `(?<![\\d])(\\d{1,2})\\.?(?:\\s+DE\\s+|[\\s-]+)(${MONTH_ALT})\\.?(?:\\s+DE\\s+|[\\s,-]+)(\\d{4}|\\d{2})(?!\\d)`,
  'g'
);
/** `Nov 22, 2026`, `November 22nd 2026`. */
const MONTH_DAY_RE = new RegExp(
  `(?<![A-Z])(${MONTH_ALT})\\.?\\s+(\\d{1,2})(?:ST|ND|RD|TH)?,?\\s+(\\d{4})(?!\\d)`,
  'g'
);

/** `14:32`, `14:32:05`, `2:32 PM`, `14.32 Uhr`, `20h15`. */
const TIME_RE =
  /(?<![\d.,:])([01]?\d|2[0-3])(:|\.|H)([0-5]\d)(?::([0-5]\d))?(?!\d|[.,]\d)\s?(A\.?M\.?|P\.?M\.?|UHR)?(?![A-Z])/g;

interface DateMatch {
  iso: string;
  ambiguous: boolean;
  start: number;
  end: number;
}

function validDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31) {
    return false;
  }
  const dim = [31, y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28];
  const days = [...dim, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]!;
  return d <= days && y >= 1990 && y <= 2099;
}

function iso(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function fullYear(y: string): number {
  return y.length === 2 ? 2000 + Number(y) : Number(y);
}

/**
 * OCR engines sometimes split the year of a numeric date into two words
 * (`11/22/2 026`, seen from ML Kit on a re-encoded photo). Re-join a year
 * when both parts make four digits starting with 19/20. The space moves to
 * the end so string positions stay valid for callers masking by index.
 */
function joinSplitYears(norm: string): string {
  return norm.replace(
    /(?<![\d.,/-])(\d{1,2}[./-]\d{1,2}[./-])(\d{1,3}) (\d{1,3})(?!\d|[.,]\d)/g,
    (all, head: string, a: string, b: string) =>
      a.length + b.length === 4 && /^(?:19|20)/.test(a + b)
        ? `${head}${a}${b} `
        : all
  );
}

/** Finds every valid date in a normalised line. */
function findDates(
  rawNorm: string,
  order: DateOrder | undefined,
  preferMDY: boolean
): DateMatch[] {
  const norm = joinSplitYears(rawNorm);
  const out: DateMatch[] = [];

  for (const m of norm.matchAll(ISO_DATE_RE)) {
    const y = Number(m[1]);
    const mo = Number(m[3]);
    const d = Number(m[4]);
    if (validDate(y, mo, d)) {
      out.push({
        iso: iso(y, mo, d),
        ambiguous: false,
        start: m.index!,
        end: m.index! + m[0].length,
      });
    }
  }

  for (const m of norm.matchAll(NUMERIC_DATE_RE)) {
    const a = Number(m[1]);
    const b = Number(m[3]);
    const sep = m[2]!.trim();
    const y = fullYear(m[4]!);
    const dmy = validDate(y, b, a) ? iso(y, b, a) : undefined;
    const mdy = validDate(y, a, b) ? iso(y, a, b) : undefined;
    const ymd =
      m[4]!.length === 2 && validDate(2000 + a, b, Number(m[4]))
        ? iso(2000 + a, b, Number(m[4]))
        : undefined;

    let chosen: string | undefined;
    const usMDY = preferMDY && sep !== '.';
    const preferred = order ?? (usMDY ? DateOrder.MDY : DateOrder.DMY);
    if (preferred === DateOrder.YMD && ymd) {
      chosen = ymd;
    } else if (preferred === DateOrder.MDY) {
      chosen = mdy ?? dmy;
    } else {
      chosen = dmy ?? mdy;
    }
    if (chosen) {
      out.push({
        iso: chosen,
        ambiguous: Boolean(dmy && mdy && dmy !== mdy),
        start: m.index!,
        end: m.index! + m[0].length,
      });
    }
  }

  for (const m of norm.matchAll(DAY_MONTH_RE)) {
    const d = Number(m[1]);
    const mo = MONTHS[m[2]!]!;
    const y = fullYear(m[3]!);
    if (validDate(y, mo, d)) {
      out.push({
        iso: iso(y, mo, d),
        ambiguous: false,
        start: m.index!,
        end: m.index! + m[0].length,
      });
    }
  }

  for (const m of norm.matchAll(MONTH_DAY_RE)) {
    const mo = MONTHS[m[1]!]!;
    const d = Number(m[2]);
    const y = Number(m[3]);
    if (validDate(y, mo, d)) {
      out.push({
        iso: iso(y, mo, d),
        ambiguous: false,
        start: m.index!,
        end: m.index! + m[0].length,
      });
    }
  }

  return out.sort((x, y) => x.start - y.start);
}

/** Replaces ranges with spaces, keeping string positions stable. */
function mask(s: string, ranges: Array<[number, number]>): string {
  let out = s;
  for (const [start, end] of ranges) {
    out = out.slice(0, start) + ' '.repeat(end - start) + out.slice(end);
  }
  return out;
}

// ─── Amounts ─────────────────────────────────────────────────────────────────

/**
 * A decimal amount: optional thousands groups (`.`, `,`, `'` or space), a
 * decimal separator (`.` or `,`, OCR sometimes adds a space after it) and
 * exactly two decimals. Optional leading `-` or trailing `-` marks a
 * negative (discount/refund) amount.
 */
const DECIMAL_RE =
  /(?<![\d.,'])(-\s?)?(\d{1,3}(?:([.,' ])\d{3})(?:\3\d{3})*|\d+)([.,]) ?(\d{2})(?![\d%])(\s?-(?![\d]))?/g;

/** An integer amount — only accepted when a currency is printed next to it. */
const INTEGER_RE =
  /(?<![\d.,'])(\d{1,3}(?:([.,' ])\d{3})(?:\2\d{3})*|\d+)(?![\d%]|[.,] ?\d)/g;

const PERCENT_RE = /\d+(?:[.,]\d+)? ?%|% ?\d+(?:[.,]\d+)?/g;

/** Symbols and codes, checked in order (longer, more specific first). */
const CURRENCY_PATTERNS: Array<[RegExp, string, boolean]> = [
  [/(?<![A-Z])US\$/, 'USD', true],
  [/(?<![A-Z])(?:CA|C)\$/, 'CAD', true],
  [/(?<![A-Z])(?:AU|A)\$/, 'AUD', true],
  [/(?<![A-Z])NZ\$/, 'NZD', true],
  [/(?<![A-Z])HK\$/, 'HKD', true],
  [/(?<![A-Z])S\$/, 'SGD', true],
  [/(?<![A-Z])R\$/, 'BRL', true],
  [/(?<![A-Z])MX\$/, 'MXN', true],
  [/€/, 'EUR', true],
  [/£/, 'GBP', true],
  [/₦/, 'NGN', true],
  [/₺/, 'TRY', true],
  [/₹/, 'INR', true],
  [/CN¥|RMB|元/, 'CNY', true],
  [/¥|円/, 'JPY', true],
  [/\$/, 'USD', true],
  [/(?<![A-Z0-9])TL(?![A-Z])/, 'TRY', true],
  [/(?<![A-Z])FR\.?(?= ?\d)|(?<=\d ?)FR\.?(?![A-Z])/, 'CHF', true],
  // Nigerian receipts often print "N" for ₦ when the glyph is missing.
  [/(?<![A-Z])N(?=\d{1,3}(?:,\d{3})*\.\d{2}(?!\d))/, 'NGN', false],
];

const ISO_CODES = [
  'EUR',
  'USD',
  'GBP',
  'NGN',
  'TRY',
  'CHF',
  'CAD',
  'AUD',
  'NZD',
  'JPY',
  'CNY',
  'INR',
  'SEK',
  'NOK',
  'DKK',
  'PLN',
  'CZK',
  'HUF',
  'ZAR',
  'KES',
  'GHS',
  'AED',
  'SAR',
  'BRL',
  'MXN',
  'SGD',
  'HKD',
];
const ISO_CODE_RE = new RegExp(
  `(?<![A-Z])(${ISO_CODES.join('|')})(?![A-Z])`,
  'g'
);

/** Finds every currency mention in a line (display text). */
function currenciesIn(text: string): Array<{ code: string; strong: boolean }> {
  const norm = normalize(text);
  const out: Array<{ code: string; strong: boolean }> = [];
  let rest = text;
  for (const [re, code, strong] of CURRENCY_PATTERNS) {
    if (re.test(normalize(rest))) {
      out.push({ code, strong });
      // Prevent "US$" from also counting as a bare "$".
      if (code !== 'USD' && re.source.includes('\\$')) {
        rest = rest.replace(new RegExp(re.source, 'g'), ' ');
      }
    }
  }
  // Codes double as words ("try", Turkish "Cad." for street), so only count
  // them next to a number or alone on the line (a column header).
  for (const m of norm.matchAll(ISO_CODE_RE)) {
    const start = m.index!;
    const end = start + m[0].length;
    const nextToNumber =
      /\d[\s*]?$/.test(norm.slice(Math.max(0, start - 2), start)) ||
      /^[\s*]?\d/.test(norm.slice(end, end + 2));
    const alone = norm.trim() === m[0];
    if (nextToNumber || alone) {
      out.push({ code: m[1]!, strong: true });
    }
  }
  return out;
}

function currencyNear(text: string, start: number, end: number) {
  const before = text.slice(Math.max(0, start - 4), start);
  const after = text.slice(end, end + 5);
  const found = currenciesIn(`${before} ${after}`);
  return found[0]?.code;
}

/** Strips thousands separators and leading zeros from an integer part. */
function cleanInteger(digits: string): string {
  const stripped = digits.replace(/[^\d]/g, '').replace(/^0+(?=\d)/, '');
  return stripped;
}

function findAmounts(text: string): Amount[] {
  const norm = normalize(text);
  // Mask dates, times and percentages so their digits aren't read as money.
  const dateRanges = findDates(norm, undefined, false).map(
    (d) => [d.start, d.end] as [number, number]
  );
  let work = mask(text, dateRanges);
  const timeRanges: Array<[number, number]> = [];
  for (const m of normalize(work).matchAll(TIME_RE)) {
    if (m[2] === ':' || m[5]) {
      timeRanges.push([m.index!, m.index! + m[0].length]);
    }
  }
  work = mask(work, timeRanges);
  work = work.replace(PERCENT_RE, (s) => ' '.repeat(s.length));

  const out: Array<Amount & { start: number }> = [];
  const decimalRanges: Array<[number, number]> = [];

  for (const m of work.matchAll(DECIMAL_RE)) {
    const thousandsSep = m[3];
    const decimalSep = m[4];
    if (thousandsSep && thousandsSep === decimalSep) {
      continue;
    }
    const start = m.index!;
    const end = start + m[0].length;
    decimalRanges.push([start, end]);
    out.push({
      value: `${cleanInteger(m[2]!)}.${m[5]}`,
      negative: Boolean(m[1] || m[6]),
      hasDecimals: true,
      currency: currencyNear(work, start, end),
      start,
    });
  }

  const intWork = mask(work, decimalRanges);
  for (const m of intWork.matchAll(INTEGER_RE)) {
    const start = m.index!;
    const end = start + m[0].length;
    const currency = currencyNear(intWork, start, end);
    if (!currency) {
      continue;
    }
    out.push({
      value: cleanInteger(m[1]!),
      negative: /-\s?$/.test(intWork.slice(Math.max(0, start - 2), start)),
      hasDecimals: false,
      currency,
      start,
    });
  }

  return out
    .sort((a, b) => a.start - b.start)
    .map(({ start: _start, ...a }) => a);
}

/** Compares two non-negative decimal strings without floating point. */
function compareDecimal(a: string, b: string): number {
  const [ai = '0', af = ''] = a.split('.');
  const [bi = '0', bf = ''] = b.split('.');
  if (ai.length !== bi.length) {
    return ai.length - bi.length;
  }
  if (ai !== bi) {
    return ai < bi ? -1 : 1;
  }
  const fa = af.padEnd(2, '0');
  const fb = bf.padEnd(2, '0');
  return fa === fb ? 0 : fa < fb ? -1 : 1;
}

function isZero(value: string): boolean {
  return /^0+(\.0+)?$/.test(value);
}

// ─── Total ───────────────────────────────────────────────────────────────────

function wordsRe(words: string[], prefix = false): RegExp {
  const alt = words
    .map((w) =>
      w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[\\s.-]*')
    )
    .join('|');
  return new RegExp(`(?<![A-Z])(?:${alt})${prefix ? '' : '(?![A-Z])'}`);
}

/** Strong: unambiguous "amount to pay" labels. */
const TOTAL_STRONG = wordsRe([
  'GRAND TOTAL',
  'TOTAL DUE',
  'AMOUNT DUE',
  'BALANCE DUE',
  'TOTAL TO PAY',
  'AMOUNT PAYABLE',
  'TOTAL PAYABLE',
  'ZU ZAHLEN',
  'GESAMTBETRAG',
  'GESAMTSUMME',
  'ENDSUMME',
  'ENDBETRAG',
  'RECHNUNGSBETRAG',
  'TOTAL A PAYER',
  'NET A PAYER',
  'MONTANT A PAYER',
  'TOTAL TTC',
  'TOTAL A PAGAR',
  'IMPORTE TOTAL',
  'TOTAL IMPORTE',
  'IMPORTE A PAGAR',
  'GENEL TOPLAM',
  'TOPLAM TUTAR',
  'ODENECEK TUTAR',
  'ODENECEK',
]);
/** Medium: the usual one-word total labels. */
const TOTAL_MEDIUM = wordsRe(['TOTAL', 'SUMME', 'GESAMT', 'TOPLAM', 'IMPORTE']);
/** Weak: generic "amount" labels, used only when nothing better is printed. */
const TOTAL_WEAK = wordsRe(['BETRAG', 'MONTANT', 'AMOUNT', 'TUTAR', 'SUM']);

/** Lines whose amount is NOT the total, even if they say "total". */
const NOT_TOTAL = wordsRe([
  // Subtotals
  'SUBTOTAL',
  'SUB TOTAL',
  'ZWISCHENSUMME',
  'SOUS TOTAL',
  'ARA TOPLAM',
  'ARATOPLAM',
  'SUMA PARCIAL',
  // Tax
  'TAX',
  'TAXES',
  'VAT',
  'GST',
  'HST',
  'PST',
  'MWST',
  'UST',
  'STEUER',
  'TVA',
  'HT',
  'IVA',
  'IGIC',
  'KDV',
  'TOPKDV',
  'BASE IMPONIBLE',
  // Change
  'CHANGE',
  'RUCKGELD',
  'WECHSELGELD',
  'RENDU',
  'RENDU MONNAIE',
  'MONNAIE',
  'CAMBIO',
  'VUELTO',
  'PARA USTU',
  // Tip
  'TIP',
  'TIPS',
  'GRATUITY',
  'TRINKGELD',
  'POURBOIRE',
  'PROPINA',
  'BAHSIS',
  // Tendered
  'CASH',
  'BAR',
  'GEGEBEN',
  'GEG',
  'TENDERED',
  'TEND',
  'ESPECES',
  'EFECTIVO',
  'ENTREGADO',
  'NAKIT',
  // Discounts & savings
  'DISCOUNT',
  'SAVINGS',
  'YOU SAVED',
  'SAVED',
  'COUPON',
  'RABATT',
  'NACHLASS',
  'REMISE',
  'DESCUENTO',
  'AHORRO',
  'INDIRIM',
]);
/** Item-count lines ("ITEMS SOLD 25"). Only disqualify labelled totals. */
const COUNT_LINE = wordsRe([
  'ITEMS',
  'ITEM',
  'QTY',
  'QUANTITY',
  'ARTIKEL',
  'ANZAHL',
  'POSITIONEN',
  'ARTICLES',
  'ARTICULOS',
  'ADET',
  'URUN',
]);
/** Net amounts before tax (prefix match: "Nettoumsatz", "Nettobetrag"). */
const NET_PREFIX = wordsRe(['NETTO'], true);
/** Markers saying the tax is already *included* in this line's amount. */
const TAX_INCLUDED = wordsRe([
  'INKL',
  'INCL',
  'INCLUDED',
  'INCLUDING',
  'INCLUIDO',
  'INCLUIDA',
  'INCLUS',
  'TTC',
  'DAHIL',
]);
const TAX_WORDS = wordsRe([
  'TAX',
  'VAT',
  'MWST',
  'UST',
  'TVA',
  'IVA',
  'KDV',
  'STEUER',
]);

/**
 * True when the line's amount can't be the total (subtotal, tax, change, …).
 * With `includeCounts`, item-count lines are excluded too — used for
 * labelled totals ("TOTAL ITEMS 3"), not for the largest-amount fallback,
 * where product lines like "Item 5,00" must still count.
 */
function isExcludedLine(norm: string, includeCounts = true): boolean {
  if (NET_PREFIX.test(norm)) {
    return true;
  }
  if (includeCounts && COUNT_LINE.test(norm)) {
    return true;
  }
  if (!NOT_TOTAL.test(norm)) {
    return false;
  }
  // "Total inkl. MwSt" / "TOTAL (IVA incluido)": the tax word alone doesn't
  // disqualify the line when the tax is included.
  if (TAX_INCLUDED.test(norm) && TAX_WORDS.test(norm)) {
    const withoutTax = norm.replace(new RegExp(TAX_WORDS.source, 'g'), ' ');
    return NOT_TOTAL.test(withoutTax);
  }
  return true;
}

function totalStrength(norm: string): number {
  if (TOTAL_STRONG.test(norm)) {
    return 1;
  }
  if (TOTAL_MEDIUM.test(norm)) {
    return 0.88;
  }
  if (TOTAL_WEAK.test(norm)) {
    return 0.65;
  }
  return 0;
}

function hasLabel(text: string): boolean {
  const letters = text.replace(/[^A-Za-zÀ-ÿ]/g, '');
  return letters.length >= 3;
}

interface TotalPick {
  field: ReceiptField;
  lineIndices: number[];
}

function findTotal(lines: Line[], amounts: Amount[][]): TotalPick | undefined {
  // How often each value appears — the total usually repeats on the payment line.
  const counts = new Map<string, number>();
  amounts.forEach((list) =>
    list
      .filter((a) => !a.negative)
      .forEach((a) => counts.set(a.value, (counts.get(a.value) ?? 0) + 1))
  );

  interface Candidate {
    value: string;
    score: number;
    lines: Line[];
  }
  const candidates: Candidate[] = [];

  lines.forEach((line, i) => {
    const strength = totalStrength(line.norm);
    if (strength === 0 || isExcludedLine(line.norm)) {
      return;
    }
    const own = amounts[i]!.filter((a) => !a.negative);
    if (own.length > 0) {
      const amount = own[own.length - 1]!;
      candidates.push({
        value: amount.value,
        score: strength * (amount.hasDecimals ? 1 : 0.9),
        lines: [line],
      });
      return;
    }
    // Amount printed on the following line (common on narrow receipts).
    for (let j = i + 1; j <= i + 2 && j < lines.length; j++) {
      const next = lines[j]!;
      if (isExcludedLine(next.norm) || totalStrength(next.norm) > 0) {
        break;
      }
      const nextAmounts = amounts[j]!.filter((a) => !a.negative);
      if (nextAmounts.length === 0) {
        continue;
      }
      const amount = nextAmounts[nextAmounts.length - 1]!;
      const labelled = hasLabel(next.text.replace(/[\d.,'\s€£$₦₺¥₹*-]/g, ''));
      candidates.push({
        value: amount.value,
        score: strength * (labelled ? 0.7 : 0.88),
        lines: [line, next],
      });
      break;
    }
  });

  let best: Candidate | undefined;
  for (const c of candidates) {
    if (isZero(c.value)) {
      continue;
    }
    const repeated = (counts.get(c.value) ?? 0) > 1 ? 0.05 : 0;
    const score = c.score + repeated;
    // Ties go to the later line: the final total follows earlier totals.
    if (!best || score >= best.score) {
      best = { ...c, score };
    }
  }

  if (best) {
    return {
      field: {
        value: best.value,
        confidence: withOcr(Math.min(0.99, best.score), best.lines),
        sources: best.lines.map(source),
      },
      lineIndices: best.lines.map((l) => l.index),
    };
  }

  // Fallback: the largest plausible amount on a line that isn't change/tax/etc.
  let fallback: { value: string; line: Line } | undefined;
  lines.forEach((line, i) => {
    if (isExcludedLine(line.norm, false)) {
      return;
    }
    for (const a of amounts[i]!) {
      if (a.negative || !a.hasDecimals || isZero(a.value)) {
        continue;
      }
      if (!fallback || compareDecimal(a.value, fallback.value) >= 0) {
        fallback = { value: a.value, line };
      }
    }
  });
  if (!fallback) {
    return undefined;
  }
  const repeated = (counts.get(fallback.value) ?? 0) > 1 ? 0.1 : 0;
  return {
    field: {
      value: fallback.value,
      confidence: withOcr(0.35 + repeated, [fallback.line]),
      sources: [source(fallback.line)],
    },
    lineIndices: [fallback.line.index],
  };
}

// ─── Currency ────────────────────────────────────────────────────────────────

function findCurrency(
  lines: Line[],
  amounts: Amount[][],
  totalLines: number[] | undefined
): ReceiptField | undefined {
  const hits: CurrencyHit[] = [];
  lines.forEach((line, i) => {
    for (const c of currenciesIn(line.text)) {
      hits.push({ code: c.code, lineIndex: i, strong: c.strong });
    }
    for (const a of amounts[i]!) {
      if (a.currency && !hits.some((h) => h.lineIndex === i)) {
        hits.push({ code: a.currency, lineIndex: i, strong: true });
      }
    }
  });
  if (hits.length === 0) {
    return undefined;
  }

  const lineOf = (i: number) => lines[i]!;

  if (totalLines && totalLines.length > 0) {
    const onTotal = hits.find((h) => totalLines.includes(h.lineIndex));
    if (onTotal) {
      return {
        value: onTotal.code,
        confidence: withOcr(onTotal.strong ? 0.95 : 0.75, [
          lineOf(onTotal.lineIndex),
        ]),
        sources: [source(lineOf(onTotal.lineIndex))],
      };
    }
    const near = hits.find((h) =>
      totalLines.some((t) => Math.abs(t - h.lineIndex) <= 2)
    );
    if (near) {
      return {
        value: near.code,
        confidence: withOcr(near.strong ? 0.85 : 0.65, [
          lineOf(near.lineIndex),
        ]),
        sources: [source(lineOf(near.lineIndex))],
      };
    }
  }

  // Most frequent code, ties broken by first appearance.
  const tally = new Map<string, CurrencyHit[]>();
  for (const h of hits) {
    tally.set(h.code, [...(tally.get(h.code) ?? []), h]);
  }
  let bestCode = hits[0]!.code;
  for (const [code, list] of tally) {
    if (list.length > tally.get(bestCode)!.length) {
      bestCode = code;
    }
  }
  const list = tally.get(bestCode)!;
  const distinct = tally.size;
  const base =
    (list[0]!.strong ? 0.6 : 0.45) + Math.min(0.2, list.length * 0.05);
  const sourceLines = [...new Set(list.map((h) => h.lineIndex))].map(lineOf);
  return {
    value: bestCode,
    confidence: withOcr(distinct > 1 ? base - 0.15 : base, sourceLines),
    sources: sourceLines.map(source),
  };
}

// ─── Merchant ────────────────────────────────────────────────────────────────

const ADDRESS_RE = new RegExp(
  [
    // Street suffixes glued to the name: "Kennedyplatz 2", "Lindenallee 12".
    '(?:PLATZ|WEG|ALLEE|GASSE|RING|DAMM|UFER)(?![A-Z])',
    // Standalone street words.
    '(?<![A-Z])(?:STREET|ST\\.|AVE|AVENUE|RD|ROAD|DR|DRIVE|BLVD|BOULEVARD|LANE|LN|WAY|HWY|HIGHWAY|SUITE|STE|PLAZA|CALLE|C/|AVDA|AV\\.|PASEO|PLAZA|RUE|BD|CHEMIN|ROUTE|CADDE|CAD\\.|CAD|CD\\.|SOKAK|SOK\\.|SK\\.|MAH\\.|MAHALLESI|BULVAR|PLOT|P\\.O\\. BOX|PO BOX)(?![A-Z])',
  ].join('|')
);
/** German street names: an address even without a house number ("Beilsteiner Str."). */
const STREET_RE = /(?:STRASSE|STRAẞE|STR\.)(?![A-Z])|(?<![A-Z])STR(?![A-Z])/;
const POSTCODE_RE =
  /^\d{4,5} [A-Z]|(?<![A-Z])[A-Z]{2} \d{5}(?:-\d{4})?(?!\d)|(?<![A-Z])[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}(?![A-Z])/;
const NOT_MERCHANT_RE = wordsRe([
  // Contact & web
  'TEL',
  'TELEFON',
  'PHONE',
  'FON',
  'FAX',
  'WWW',
  'HTTP',
  'HTTPS',
  'EMAIL',
  'E MAIL',
  // Tax ids
  'UST ID',
  'USTID',
  'UST IDNR',
  'UST ID NR',
  'UST TD',
  'STEUERNR',
  'STEUER NR',
  'ST NR',
  'VAT',
  'VAT NO',
  'TVA',
  'SIRET',
  'SIREN',
  'NIF',
  'CIF',
  'VKN',
  'VERGI',
  'TAX ID',
  'ABN',
  // Receipt furniture
  'RECEIPT',
  'KASSENBON',
  'BON',
  'BELEG',
  'RECHNUNG',
  'QUITTUNG',
  'INVOICE',
  'FACTURA',
  'TICKET',
  'RECU',
  'FATURA',
  'FIS',
  'FIS NO',
  'KOPIE',
  'COPY',
  'DUPLICATE',
  'DUPLICATA',
  'ORIGINAL',
  'CUSTOMER COPY',
  'KASSE',
  'CASHIER',
  'KASSIERER',
  'OPERATOR',
  'MANAGER',
  'TERMINAL',
  'TRANS',
  'TRANSACTION',
  'TABLE',
  'TISCH',
  'MESA',
  // Greetings
  'WELCOME',
  'WILLKOMMEN',
  'BIENVENUE',
  'BIENVENIDO',
  'BIENVENIDOS',
  'HOS GELDINIZ',
  'THANK YOU',
  'THANKS',
  'DANKE',
  'VIELEN DANK',
  'MERCI',
  'GRACIAS',
  'TESEKKUR',
  'TESEKKURLER',
]);
const SUFFIX_RE =
  /\s*(?:#\s*\d+|(?<![A-Za-z])(?:store|filiale|branch|magasin|tienda|sube|şube)\s*(?:no\.?|nr\.?)?\s*#?\s*\d+)\s*$/i;

function stripDecoration(text: string): string {
  return text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}.)'’]+$/gu, '').trim();
}

function cleanMerchant(text: string): string {
  return stripDecoration(stripDecoration(text).replace(SUFFIX_RE, ''));
}

function rejectMerchant(line: Line, amounts: Amount[]): boolean {
  const cleaned = cleanMerchant(line.text);
  const letters = cleaned.replace(/[^\p{L}]/gu, '').length;
  const digits = cleaned.replace(/[^\d]/g, '').length;
  if (letters < 2 || digits > letters) {
    return true;
  }
  if (amounts.length > 0) {
    return true;
  }
  const norm = line.norm;
  if (findDates(norm, undefined, false).length > 0) {
    return true;
  }
  if (/(?<!\d)([01]?\d|2[0-3]):[0-5]\d(?!\d)/.test(norm)) {
    return true;
  }
  if (/@|\.(COM|DE|FR|ES|CO\.UK|UK|NET|ORG|TR|NG)(?![A-Z])/.test(norm)) {
    return true;
  }
  if (/#\s*\d|[A-Z]#/.test(normalize(cleaned))) {
    return true;
  }
  if (NOT_MERCHANT_RE.test(norm)) {
    return true;
  }
  if (STREET_RE.test(norm) || (/\d/.test(norm) && ADDRESS_RE.test(norm))) {
    return true;
  }
  if (POSTCODE_RE.test(norm)) {
    return true;
  }
  return false;
}

function findMerchant(
  lines: Line[],
  amounts: Amount[][]
): ReceiptField | undefined {
  const fromBlocks = lines.some((l) => l.height !== undefined);
  const region = fromBlocks
    ? lines.filter((l) => (l.top ?? 0) < 0.3)
    : lines.slice(0, Math.max(5, Math.ceil(lines.length * 0.25)));
  const candidates = region.filter(
    (l) => !rejectMerchant(l, amounts[l.index]!)
  );
  if (candidates.length === 0) {
    return undefined;
  }

  if (!fromBlocks) {
    const first = candidates[0]!;
    return {
      value: cleanMerchant(first.text),
      confidence: first.index === 0 ? 0.7 : 0.6,
      sources: [source(first)],
    };
  }

  const heights = lines
    .map((l) => l.height ?? 0)
    .filter((h) => h > 0)
    .sort((a, b) => a - b);
  const median = heights[Math.floor(heights.length / 2)] ?? 0.01;
  // The topmost candidate wins, unless one of the next two is clearly taller
  // (a logo-sized name under a small slogan). OCR line heights are noisy, so
  // only a large difference counts.
  let picked = candidates[0]!;
  for (const other of candidates.slice(1, 3)) {
    if ((other.height ?? 0) >= 1.6 * (picked.height ?? median)) {
      picked = other;
    }
  }
  const prominence = (picked.height ?? median) / median;
  const confidence = 0.6 + 0.3 * Math.max(0, Math.min(1, prominence - 1));
  return {
    value: cleanMerchant(picked.text),
    confidence: withOcr(confidence, [picked]),
    sources: [source(picked)],
  };
}

// ─── Date & time ─────────────────────────────────────────────────────────────

const DATE_LABEL = wordsRe([
  'DATUM',
  'DATE',
  'FECHA',
  'TARIH',
  'DATA',
  'LE',
  'KAUFDATUM',
  'BELEGDATUM',
]);
/** Dates that are not the purchase date (return windows, expiry, …). */
const DATE_PENALTY = wordsRe([
  'BIS',
  'UNTIL',
  'VALID',
  'GULTIG',
  'EXPIRES',
  'EXPIRY',
  'EXP',
  'RETURN',
  'RETURNS',
  'RUCKGABE',
  'UMTAUSCH',
  'ERSTATTUNG',
  'BEST BEFORE',
  'MHD',
  'HASTA',
  'VALIDO',
  'JUSQU',
  'AVANT',
  'GECERLI',
  'IADE',
]);
const TIME_LABEL = wordsRe([
  'ZEIT',
  'UHRZEIT',
  'TIME',
  'HORA',
  'HEURE',
  'SAAT',
]);

interface DatePick {
  field: ReceiptField;
  lineIndex: number;
}

function findDate(
  lines: Line[],
  order: DateOrder | undefined,
  currency: string | undefined
): DatePick | undefined {
  const preferMDY = currency === 'USD';
  const counts = new Map<string, number>();
  const found: Array<{ line: Line; match: DateMatch }> = [];
  for (const line of lines) {
    for (const match of findDates(line.norm, order, preferMDY)) {
      found.push({ line, match });
      counts.set(match.iso, (counts.get(match.iso) ?? 0) + 1);
    }
  }
  if (found.length === 0) {
    return undefined;
  }

  let best: { line: Line; match: DateMatch; score: number } | undefined;
  for (const { line, match } of found) {
    const labelled = DATE_LABEL.test(line.norm);
    const hasTime = findTimes(line.norm).length > 0;
    let score = labelled ? 0.95 : hasTime ? 0.85 : 0.75;
    if (DATE_PENALTY.test(line.norm) && !labelled) {
      score *= 0.5;
    }
    if (match.ambiguous && !order) {
      score *= 0.8;
    }
    if ((counts.get(match.iso) ?? 0) > 1) {
      score = Math.min(0.99, score + 0.03);
    }
    if (!best || score > best.score) {
      best = { line, match, score };
    }
  }
  const pick = best!;
  return {
    field: {
      value: pick.match.iso,
      confidence: withOcr(pick.score, [pick.line]),
      sources: [source(pick.line)],
    },
    lineIndex: pick.line.index,
  };
}

function findTimes(norm: string): string[] {
  const dateRanges = findDates(norm, undefined, false).map(
    (d) => [d.start, d.end] as [number, number]
  );
  const work = mask(norm, dateRanges);
  const out: string[] = [];
  for (const m of work.matchAll(TIME_RE)) {
    const sep = m[2];
    const suffix = (m[5] ?? '').replace(/\./g, '');
    // "14.32" is a price unless followed by "Uhr" or AM/PM.
    if (sep === '.' && !suffix) {
      continue;
    }
    if (sep === 'H' && suffix) {
      continue;
    }
    let h = Number(m[1]);
    const min = m[3]!;
    if (suffix === 'PM' && h < 12) {
      h += 12;
    } else if (suffix === 'AM' && h === 12) {
      h = 0;
    } else if ((suffix === 'AM' || suffix === 'PM') && h > 12) {
      continue;
    }
    out.push(`${String(h).padStart(2, '0')}:${min}`);
  }
  return out;
}

function findTime(
  lines: Line[],
  dateLine: number | undefined
): ReceiptField | undefined {
  let best: { line: Line; value: string; score: number } | undefined;
  for (const line of lines) {
    const times = findTimes(line.norm);
    if (times.length === 0) {
      continue;
    }
    const labelled = TIME_LABEL.test(line.norm);
    const sameAsDate = dateLine !== undefined && line.index === dateLine;
    const nearDate =
      dateLine !== undefined && Math.abs(line.index - dateLine) <= 1;
    const score = labelled ? 0.95 : sameAsDate ? 0.9 : nearDate ? 0.85 : 0.7;
    if (!best || score > best.score) {
      best = { line, value: times[0]!, score };
    }
  }
  if (!best) {
    return undefined;
  }
  return {
    value: best.value,
    confidence: withOcr(best.score, [best.line]),
    sources: [source(best.line)],
  };
}
