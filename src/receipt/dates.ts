import {
  MONTHS,
  MONTH_PATTERN,
  TIME_LABEL_WORDS,
  wordsPattern,
} from './keywords';
import type { Range } from './text';
import { DateOrder } from './types';

/**
 * A date found on a line. Numeric dates like `03/04/2026` can be read more
 * than one way, so every valid reading is kept; {@link resolveDate} picks
 * one once the receipt's locale is known.
 */
export interface DateMatch {
  start: number;
  end: number;
  /** The only reading, for unambiguous formats (`2026-11-22`, `22 Nov 2026`). */
  fixed?: string;
  /** Readings of a numeric date as day-first, month-first and year-first (when valid). */
  dayFirst?: string;
  monthFirst?: string;
  yearFirst?: string;
  /** Separator of a numeric date: `.`, `/` or `-`. */
  separator?: string;
}

/** A time found on a line, as 24-hour `HH:mm`. */
export interface TimeMatch {
  start: number;
  end: number;
  value: string;
}

// ─── Patterns ────────────────────────────────────────────────────────────────

/** `22.11.2026`, `22. 11. 2026`, `22/11/26`, `11-22-2026`. */
const NUMERIC_DATE =
  /(?<![\d.,/-])(\d{1,2})( ?[./-] ?)(\d{1,2})\2(\d{4}|\d{2})(?!\d|[.,]\d)/g;
/** `2026-11-22`, `2026/11/22`, `2026.11.22`. */
const ISO_DATE = /(?<![\d.,/-])(\d{4})([./-])(\d{1,2})\2(\d{1,2})(?!\d)/g;
/** `22 Nov 2026`, `22nd Nov 2026`, `22. November 2026`, `22 de noviembre de 2026`, `22-Nov-26`. */
const DAY_MONTH = new RegExp(
  `(?<!\\d)(\\d{1,2})(?:ST|ND|RD|TH)?\\.?(?:\\s+DE\\s+|[\\s-]+)(${MONTH_PATTERN})\\.?(?:\\s+DE\\s+|[\\s,-]+)(\\d{4}|\\d{2})(?!\\d)`,
  'g'
);
/** `Nov 22, 2026`, `November 22nd 2026`. */
const MONTH_DAY = new RegExp(
  `(?<![A-Z])(${MONTH_PATTERN})\\.?\\s+(\\d{1,2})(?:ST|ND|RD|TH)?,?\\s+(\\d{4})(?!\\d)`,
  'g'
);
/** OCR split inside a year: `11/22/2 026`. */
const SPLIT_YEAR =
  /(?<![\d.,/-])(\d{1,2}[./-]\d{1,2}[./-])(\d{1,3}) (\d{1,3})(?!\d|[.,]\d)/g;

/**
 * `14:32`, `14:32:05`, `2:32 PM`, `14.32 Uhr`, `20h15`. Not preceded by a
 * digit, letter or decimal mark, nor by `digit:` (the seconds of `14:32:05`).
 */
const TIME =
  /(?<![\dA-Z.,])(?<!\d:)(\d{1,2})(:|\.|H)([0-5]\d)(?::([0-5]\d))?(?!\d|[.,]\d)\s?(A\.?M\.?|P\.?M\.?|UHR)?(?![A-Z])/g;
/** A time label right before the time ("SAAT 18.20", "Zeit: 14.32"). */
const TIME_LABEL_BEFORE = new RegExp(
  `(?<![A-Z])(?:${wordsPattern(TIME_LABEL_WORDS)})[\\s:.]*$`
);

// ─── Dates ───────────────────────────────────────────────────────────────────

/** Finds every valid date in a normalised line, in order. */
export function findDates(norm: string): DateMatch[] {
  const text = joinSplitYears(norm);
  const matches: DateMatch[] = [
    ...isoDates(text),
    ...numericDates(text),
    ...writtenDates(text),
  ];
  return matches.sort((a, b) => a.start - b.start);
}

/**
 * Picks the reading of a date.
 * @param order        Caller's explicit order, if any.
 * @param monthFirst   True for US receipts: `/` and `-` dates default to month-first.
 */
export function resolveDate(
  match: DateMatch,
  order: DateOrder | undefined,
  monthFirst: boolean
): { iso: string; ambiguous: boolean } | undefined {
  if (match.fixed) {
    return { iso: match.fixed, ambiguous: false };
  }
  const { dayFirst, monthFirst: mdy, yearFirst } = match;
  const preferred =
    order ??
    (monthFirst && match.separator !== '.' ? DateOrder.MDY : DateOrder.DMY);

  let iso: string | undefined;
  if (preferred === DateOrder.YMD && yearFirst) {
    iso = yearFirst;
  } else if (preferred === DateOrder.MDY) {
    iso = mdy ?? dayFirst;
  } else {
    iso = dayFirst ?? mdy;
  }
  if (!iso) {
    return undefined;
  }
  return { iso, ambiguous: Boolean(dayFirst && mdy && dayFirst !== mdy) };
}

/**
 * OCR engines sometimes split the year of a numeric date into two words
 * (`11/22/2 026`, seen from ML Kit on a re-encoded photo). Re-join a year
 * when both parts make four digits starting with 19/20. The space moves to
 * the end so positions stay valid.
 */
export function joinSplitYears(norm: string): string {
  return norm.replace(SPLIT_YEAR, (all, head: string, a: string, b: string) =>
    a.length + b.length === 4 && /^(?:19|20)/.test(a + b)
      ? `${head}${a}${b} `
      : all
  );
}

function isoDates(text: string): DateMatch[] {
  const out: DateMatch[] = [];
  for (const m of text.matchAll(ISO_DATE)) {
    const fixed = isoIfValid(Number(m[1]), Number(m[3]), Number(m[4]));
    if (fixed) {
      out.push({ ...rangeOf(m), fixed });
    }
  }
  return out;
}

function numericDates(text: string): DateMatch[] {
  const out: DateMatch[] = [];
  for (const m of text.matchAll(NUMERIC_DATE)) {
    const first = Number(m[1]);
    const second = Number(m[3]);
    const yearText = m[4]!;
    const year = fullYear(yearText);
    const match: DateMatch = {
      ...rangeOf(m),
      separator: m[2]!.trim(),
      dayFirst: isoIfValid(year, second, first),
      monthFirst: isoIfValid(year, first, second),
      yearFirst:
        yearText.length === 2
          ? isoIfValid(
              fullYear(m[1]!.padStart(2, '0')),
              second,
              Number(yearText)
            )
          : undefined,
    };
    if (match.dayFirst || match.monthFirst || match.yearFirst) {
      out.push(match);
    }
  }
  return out;
}

function writtenDates(text: string): DateMatch[] {
  const out: DateMatch[] = [];
  for (const m of text.matchAll(DAY_MONTH)) {
    const fixed = isoIfValid(fullYear(m[3]!), MONTHS[m[2]!]!, Number(m[1]));
    if (fixed) {
      out.push({ ...rangeOf(m), fixed });
    }
  }
  for (const m of text.matchAll(MONTH_DAY)) {
    const fixed = isoIfValid(Number(m[3]), MONTHS[m[1]!]!, Number(m[2]));
    if (fixed) {
      out.push({ ...rangeOf(m), fixed });
    }
  }
  return out;
}

/**
 * Two-digit years: 90–99 are the 1990s, everything else this century.
 * (Purchase dates before 1990 are rejected anyway.)
 */
function fullYear(year: string): number {
  if (year.length !== 2) {
    return Number(year);
  }
  const yy = Number(year);
  return yy >= 90 ? 1900 + yy : 2000 + yy;
}

/** `yyyy-MM-dd` when the date exists on the calendar and is plausible for a receipt. */
function isoIfValid(
  year: number,
  month: number,
  day: number
): string | undefined {
  if (year < 1990 || year > 2099 || month < 1 || month > 12 || day < 1) {
    return undefined;
  }
  if (day > daysInMonth(year, month)) {
    return undefined;
  }
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function daysInMonth(year: number, month: number): number {
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][
    month - 1
  ]!;
}

// ─── Times ───────────────────────────────────────────────────────────────────

/**
 * Finds times in a normalised line whose dates are already blanked out.
 * `14.32` is a price unless it is followed by `Uhr`/AM/PM or directly
 * preceded by a time label (`SAAT 18.20`).
 */
export function findTimes(norm: string): TimeMatch[] {
  const out: TimeMatch[] = [];
  for (const m of norm.matchAll(TIME)) {
    const value = timeValue(m, norm);
    if (value) {
      out.push({ ...rangeOf(m), value });
    }
  }
  return out;
}

function timeValue(m: RegExpMatchArray, norm: string): string | undefined {
  const [, hourText = '', separator, minute = '', , rawSuffix] = m;
  const suffix = (rawSuffix ?? '').replace(/\./g, '');
  if (separator === '.' && !suffix && !labelledTime(norm, m.index!)) {
    return undefined;
  }
  if (separator === 'H' && (suffix || hourText.length !== 2)) {
    return undefined;
  }
  const hour = to24Hour(Number(hourText), suffix);
  return hour === undefined ? undefined : `${pad2(hour)}:${minute}`;
}

function labelledTime(norm: string, start: number): boolean {
  return TIME_LABEL_BEFORE.test(norm.slice(Math.max(0, start - 12), start));
}

function to24Hour(hour: number, suffix: string): number | undefined {
  if (suffix === 'AM' || suffix === 'PM') {
    if (hour < 1 || hour > 12) {
      return undefined;
    }
    if (suffix === 'PM') {
      return hour === 12 ? 12 : hour + 12;
    }
    return hour === 12 ? 0 : hour;
  }
  return hour <= 23 ? hour : undefined;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function rangeOf(m: RegExpMatchArray): { start: number; end: number } {
  return { start: m.index!, end: m.index! + m[0].length };
}

/** Ranges of the given matches, for blanking them out. */
export function rangesOf(
  matches: ReadonlyArray<{ start: number; end: number }>
): Range[] {
  return matches.map((m) => [m.start, m.end] as const);
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}
