import { currencyTouching, type CurrencyMention } from './currency';
import { blankOut, type Range } from './text';

/** A money amount found on a line. */
export interface Amount {
  /** Decimal string without sign or thousands separators: `"1234.56"`, or `"1200"` for integers. */
  value: string;
  /** Printed as negative: `-12.00`, `(12.00)`, `12.00-`, `12.00 CR`. */
  negative: boolean;
  /** False for integer amounts (only accepted next to a currency). */
  hasDecimals: boolean;
  /** Currency printed directly next to the amount. */
  currency?: CurrencyMention;
  /**
   * The right-hand side of arithmetic (`3 x 4.00`, `12,00 - 2,00`): a
   * factor or term, not a line total.
   */
  isOperand: boolean;
  start: number;
  end: number;
}

/**
 * A decimal amount: optional thousands groups (`.`, `,`, `'` or space), a
 * decimal mark (`.` or `,`; OCR sometimes adds a space after it) and exactly
 * two decimals. Not followed by another digit, `%`, or another decimal
 * group (`1.23,45` and `12.00.50` are malformed, not amounts).
 */
const DECIMAL =
  /(?<![\d.,'])(\d{1,3}(?:([.,' ])\d{3})(?:\2\d{3})*|\d+)([.,]) ?(\d{2})(?![\d%]|[.,]\d)/g;
/** An integer amount — only kept when a currency is printed next to it. */
const INTEGER =
  /(?<![\d.,'])(\d{1,3}(?:([.,' ])\d{3})(?:\2\d{3})*|\d+)(?![\d%]|[.,] ?\d)/g;
/** Percentages (`19%`, `19,00 %`, `% 8`), blanked out before reading amounts. */
const PERCENT = /(?<![\d.,])\d+(?:[.,]\d+)? ?%|% ?\d+(?:[.,]\d+)?/g;

const MINUS = '[-−–]';
const SYMBOL = '[$€£₦₺¥₹]';
/** A sign before the digits: "-12.00", "- 12.00", "-$12.00", "$-12.00". Group 1 is what precedes the sign. */
const SIGN_BEFORE = new RegExp(
  `(\\S?)\\s*${MINUS}\\s?(?:${SYMBOL}\\s?)?$|(\\S?)\\s*${SYMBOL}\\s?${MINUS}$`
);
/** A trailing minus at the end of the line or before a 1–2 letter tax code ("0,25-", "0,25- A"). */
const SIGN_AFTER = new RegExp(
  `^\\s?${MINUS}(?=\\s*$|\\s+[A-Z*]{1,2}(?:\\s|$))`
);
const CREDIT_AFTER = /^\s?CR(?![A-Z])/;
const OPEN_BRACKET_BEFORE = new RegExp(`\\(\\s?(?:${SYMBOL}\\s?)?$`);
const CLOSE_BRACKET_AFTER = /^\s?\)/;
/** "4.00" in "3 x 4.00", "2,00" in "12,00 - 2,00". */
const OPERATOR_BEFORE = new RegExp(`\\d\\s*(?:${MINUS}|[+x×*/])\\s*$`, 'i');

/**
 * Finds the money amounts on a normalised line.
 * @param norm     The normalised line.
 * @param ignored  Ranges already read as dates or times.
 */
export function findAmounts(norm: string, ignored: readonly Range[]): Amount[] {
  const text = blankOut(norm, ignored).replace(PERCENT, (s) =>
    ' '.repeat(s.length)
  );
  const decimals = decimalAmounts(text);
  const integers = integerAmounts(blankOut(text, decimals.map(rangeOfAmount)));
  return [...decimals, ...integers].sort((a, b) => a.start - b.start);
}

/** Compares two non-negative decimal strings without floating point. */
export function compareDecimal(a: string, b: string): number {
  const [aInt = '0', aFrac = ''] = a.split('.');
  const [bInt = '0', bFrac = ''] = b.split('.');
  if (aInt.length !== bInt.length) {
    return aInt.length - bInt.length;
  }
  if (aInt !== bInt) {
    return aInt < bInt ? -1 : 1;
  }
  const fa = aFrac.padEnd(2, '0');
  const fb = bFrac.padEnd(2, '0');
  return fa === fb ? 0 : fa < fb ? -1 : 1;
}

/** True for `0`, `0.00`, … */
export function isZero(value: string): boolean {
  return /^0+(\.0+)?$/.test(value);
}

/** The amount as a signed decimal string (`"-12.00"` for a refund). */
export function signedValue(amount: Amount): string {
  return amount.negative ? `-${amount.value}` : amount.value;
}

function decimalAmounts(text: string): Amount[] {
  const out: Amount[] = [];
  for (const m of text.matchAll(DECIMAL)) {
    const [, integerPart = '', thousandsMark, decimalMark, fraction] = m;
    if (thousandsMark && thousandsMark === decimalMark) {
      continue;
    }
    out.push(
      describe(
        text,
        m.index!,
        m[0].length,
        `${digitsOnly(integerPart)}.${fraction}`,
        true
      )
    );
  }
  return out;
}

function integerAmounts(text: string): Amount[] {
  const out: Amount[] = [];
  for (const m of text.matchAll(INTEGER)) {
    const amount = describe(
      text,
      m.index!,
      m[0].length,
      digitsOnly(m[1]!),
      false
    );
    if (amount.currency) {
      out.push(amount);
    }
  }
  return out;
}

function describe(
  text: string,
  start: number,
  length: number,
  value: string,
  hasDecimals: boolean
): Amount {
  const end = start + length;
  const before = text.slice(Math.max(0, start - 10), start);
  const after = text.slice(end, end + 10);
  return {
    value,
    negative: isNegative(before, after),
    hasDecimals,
    currency: currencyTouching(text, start, end),
    isOperand: OPERATOR_BEFORE.test(before),
    start,
    end,
  };
}

function isNegative(before: string, after: string): boolean {
  const sign = SIGN_BEFORE.exec(before);
  // A minus right after another number is subtraction, not a sign.
  const signedBefore = sign !== null && !/\d/.test(sign[1] ?? sign[2] ?? '');
  const bracketed =
    OPEN_BRACKET_BEFORE.test(before) && CLOSE_BRACKET_AFTER.test(after);
  return (
    signedBefore ||
    bracketed ||
    SIGN_AFTER.test(after) ||
    CREDIT_AFTER.test(after)
  );
}

/** Strips thousands separators and leading zeros from an integer part. */
function digitsOnly(integerPart: string): string {
  return integerPart.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
}

function rangeOfAmount(a: Amount): Range {
  return [a.start, a.end];
}
