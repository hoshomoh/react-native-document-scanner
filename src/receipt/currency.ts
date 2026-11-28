/**
 * Currency symbols and codes: finding them on a line, and finding the one
 * printed right next to an amount.
 */

/** A currency printed on the receipt. */
export interface CurrencyMention {
  /** ISO 4217 code. */
  code: string;
  /**
   * False for mentions that could mean several currencies or something
   * else: a bare `$` (USD, CAD, AUD, MXN, …) or `N` used for `₦`.
   */
  strong: boolean;
}

/** What must surround a token on a line for it to count. */
type Requirement =
  /** Counts anywhere (unmistakable symbols such as `€`). */
  | 'none'
  /** Must touch a number, or stand alone on the line (letter codes such as `EUR`, `TL` — they double as words). */
  | 'number'
  /** Must touch a decimal amount (`Fr. 5.00` — `FR` alone is also a VAT-id prefix). */
  | 'decimal';

interface CurrencyToken {
  /** Regex source of the token, including its own word boundaries. */
  pattern: string;
  code: string;
  strong: boolean;
  requires: Requirement;
}

/** Letters may not continue before/after a letter token. */
const WORD_START = '(?<![A-Z])';
const WORD_END = '(?![A-Z])';
const letters = (pattern: string) => `${WORD_START}${pattern}${WORD_END}`;

const ISO_CODES = [
  'EUR', 'USD', 'GBP', 'NGN', 'TRY', 'CHF', 'CAD', 'AUD', 'NZD', 'JPY', 'CNY',
  'INR', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'RON', 'BGN', 'ZAR', 'KES',
  'GHS', 'AED', 'SAR', 'BRL', 'MXN', 'SGD', 'HKD', 'ILS', 'EGP', 'MAD', 'THB',
  'KRW', 'UAH',
] as const; // prettier-ignore

/**
 * Every token, most specific first: at a given position the first matching
 * token wins, so `US$` is read as one token and never also as a bare `$`.
 */
const TOKENS: readonly CurrencyToken[] = [
  { pattern: `${WORD_START}US\\$`, code: 'USD', strong: true, requires: 'none' },
  { pattern: `${WORD_START}(?:CA|C)\\$`, code: 'CAD', strong: true, requires: 'none' },
  { pattern: `${WORD_START}(?:AU|A)\\$`, code: 'AUD', strong: true, requires: 'none' },
  { pattern: `${WORD_START}NZ\\$`, code: 'NZD', strong: true, requires: 'none' },
  { pattern: `${WORD_START}HK\\$`, code: 'HKD', strong: true, requires: 'none' },
  { pattern: `${WORD_START}S\\$`, code: 'SGD', strong: true, requires: 'none' },
  { pattern: `${WORD_START}R\\$`, code: 'BRL', strong: true, requires: 'none' },
  { pattern: `${WORD_START}MX\\$`, code: 'MXN', strong: true, requires: 'none' },
  { pattern: '€', code: 'EUR', strong: true, requires: 'none' },
  { pattern: '£', code: 'GBP', strong: true, requires: 'none' },
  { pattern: '₦', code: 'NGN', strong: true, requires: 'none' },
  { pattern: '₺', code: 'TRY', strong: true, requires: 'none' },
  { pattern: '₹', code: 'INR', strong: true, requires: 'none' },
  { pattern: 'CN¥|元', code: 'CNY', strong: true, requires: 'none' },
  { pattern: '¥|円', code: 'JPY', strong: true, requires: 'none' },
  { pattern: '\\$', code: 'USD', strong: false, requires: 'none' },
  { pattern: letters('EURO?S?'), code: 'EUR', strong: true, requires: 'number' },
  { pattern: letters('RMB'), code: 'CNY', strong: true, requires: 'number' },
  { pattern: letters('TL'), code: 'TRY', strong: true, requires: 'number' },
  { pattern: `${WORD_START}S?FR\\.?${WORD_END}`, code: 'CHF', strong: true, requires: 'decimal' },
  ...ISO_CODES.filter((c) => c !== 'EUR').map(
    (code): CurrencyToken => ({ pattern: letters(code), code, strong: true, requires: 'number' })
  ),
]; // prettier-ignore

const TOKEN_ALTERNATION = TOKENS.map((t) => t.pattern).join('|');
/** Any token, anywhere on a line. */
const ANY_TOKEN = new RegExp(TOKEN_ALTERNATION, 'g');
/** A token ending right before an amount (optionally followed by a space or `*`). */
const TOKEN_BEFORE = new RegExp(`(?:${TOKEN_ALTERNATION})[\\s*]?$`);
/** A token starting right after an amount. */
const TOKEN_AFTER = new RegExp(`^[\\s*]?(?:${TOKEN_ALTERNATION})`);
/** Each token on its own, for telling which one matched. */
const EXACT = TOKENS.map((t) => ({
  token: t,
  re: new RegExp(`^(?:${t.pattern})$`),
}));

/** `N1,234.00`: Nigerian receipts print `N` when the `₦` glyph is missing. */
const NAIRA_LETTER_BEFORE = /(?<![A-Z])N$/;
const NAIRA_AMOUNT = /^\d{1,3}(?:,\d{3})*\.\d{2}$/;

const DECIMAL_AFTER = /^[\s*]?\d[\d.,' ]*[.,]\d{2}(?!\d)/;
const DECIMAL_BEFORE = /\d[.,]\d{2}[\s*]?$/;
const NUMBER_AFTER = /^[\s*]?\d/;
const NUMBER_BEFORE = /\d[\s*]?$/;

/** Every currency mentioned on a normalised line. */
export function currenciesIn(norm: string): CurrencyMention[] {
  const mentions: CurrencyMention[] = [];
  for (const m of norm.matchAll(ANY_TOKEN)) {
    const token = tokenFor(m[0]);
    const start = m.index!;
    if (token && requirementMet(token, norm, start, start + m[0].length)) {
      mentions.push({ code: token.code, strong: token.strong });
    }
  }
  return mentions;
}

/**
 * The currency printed directly before or after an amount, e.g. `€` in
 * `€ 12,00`, `EUR` in `1200 EUR`, `$` in `-$12.00`.
 * @param norm   The normalised line.
 * @param start  Start of the amount's digits.
 * @param end    End of the amount's digits.
 */
export function currencyTouching(
  norm: string,
  start: number,
  end: number
): CurrencyMention | undefined {
  // Skip a sign or bracket between the currency and the digits: "$-12.00", "(€12,00)".
  const before = norm
    .slice(Math.max(0, start - 8), start)
    .replace(/[-−–(]\s?$/, '');
  const amountText = norm.slice(start, end);

  const beforeMatch = TOKEN_BEFORE.exec(before);
  if (beforeMatch) {
    const token = tokenFor(beforeMatch[0].replace(/[\s*]$/, ''));
    if (
      token &&
      (token.requires !== 'decimal' || /[.,]\d{2}$/.test(amountText))
    ) {
      return { code: token.code, strong: token.strong };
    }
  }
  if (NAIRA_LETTER_BEFORE.test(before) && NAIRA_AMOUNT.test(amountText)) {
    return { code: 'NGN', strong: false };
  }
  const afterMatch = TOKEN_AFTER.exec(norm.slice(end, end + 8));
  if (afterMatch) {
    const token = tokenFor(afterMatch[0].replace(/^[\s*]/, ''));
    if (
      token &&
      (token.requires !== 'decimal' || /[.,]\d{2}$/.test(amountText))
    ) {
      return { code: token.code, strong: token.strong };
    }
  }
  return undefined;
}

/** Replaces every currency symbol or code with spaces (positions unchanged). */
export function blankOutCurrencies(norm: string): string {
  return norm.replace(ANY_TOKEN, (s) => ' '.repeat(s.length));
}

function tokenFor(text: string): CurrencyToken | undefined {
  return EXACT.find(({ re }) => re.test(text))?.token;
}

function requirementMet(
  token: CurrencyToken,
  norm: string,
  start: number,
  end: number
): boolean {
  const before = norm.slice(0, start);
  const after = norm.slice(end);
  switch (token.requires) {
    case 'none':
      return true;
    case 'decimal':
      return DECIMAL_BEFORE.test(before) || DECIMAL_AFTER.test(after);
    case 'number':
      return (
        NUMBER_BEFORE.test(before) ||
        NUMBER_AFTER.test(after) ||
        norm.trim() === norm.slice(start, end)
      );
  }
}
