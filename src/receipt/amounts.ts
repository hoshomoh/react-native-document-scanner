import { currencyTouching, type CurrencyMention } from './currency';
import { blankOut, type Range } from './text';

export interface Amount {
  /** No sign or thousands separators: `"1234.56"`, or `"1200"` for integers. */
  value: string;
  negative: boolean;
  hasDecimals: boolean;
  currency?: CurrencyMention;
  isOperand: boolean;
  start: number;
  end: number;
}

/** OCR sometimes puts a space after the decimal mark. */
const DECIMAL =
  /(?<![\d.,'])(\d{1,3}(?:([.,' ])\d{3})(?:\2\d{3})*|\d+)([.,]) ?(\d{2})(?![\d%]|[.,]\d)/g;
const INTEGER =
  /(?<![\d.,'])(\d{1,3}(?:([.,' ])\d{3})(?:\2\d{3})*|\d+)(?![\d%]|[.,] ?\d)/g;
const PERCENT = /(?<![\d.,])\d+(?:[.,]\d+)? ?%|% ?\d+(?:[.,]\d+)?/g;

const MINUS = '[-−–]';
const SYMBOL = '[$€£₦₺¥₹]';
const SIGN_BEFORE = new RegExp(
  `(\\S?)\\s*${MINUS}\\s?(?:${SYMBOL}\\s?)?$|(\\S?)\\s*${SYMBOL}\\s?${MINUS}$`
);
/** The letters after a trailing minus are a tax code (`0,25- A`). */
const SIGN_AFTER = new RegExp(
  `^\\s?${MINUS}(?=\\s*$|\\s+[A-Z*]{1,2}(?:\\s|$))`
);
const CREDIT_AFTER = /^\s?CR(?![A-Z])/;
const OPEN_BRACKET_BEFORE = new RegExp(`\\(\\s?(?:${SYMBOL}\\s?)?$`);
const CLOSE_BRACKET_AFTER = /^\s?\)/;
const OPERATOR_BEFORE = new RegExp(`\\d\\s*(?:${MINUS}|[+x×*/])\\s*$`, 'i');

export function findAmounts(norm: string, ignored: readonly Range[]): Amount[] {
  const text = blankOut(norm, ignored).replace(PERCENT, (s) =>
    ' '.repeat(s.length)
  );
  const decimals = decimalAmounts(text);
  const integers = integerAmounts(blankOut(text, decimals.map(rangeOfAmount)));
  return [...decimals, ...integers].sort((a, b) => a.start - b.start);
}

/** Both must be unsigned. */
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

export function isZero(value: string): boolean {
  return /^0+(\.0+)?$/.test(value);
}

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
  // A minus right after a number is subtraction.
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

function digitsOnly(integerPart: string): string {
  return integerPart.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
}

function rangeOfAmount(a: Amount): Range {
  return [a.start, a.end];
}
