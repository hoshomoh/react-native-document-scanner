export interface CurrencyMention {
  /** ISO 4217. */
  code: string;
  strong: boolean;
}

type Requirement =
  | 'none'
  /** Letter codes double as words. */
  | 'number'
  /** `FR` alone is also a VAT-id prefix. */
  | 'decimal';

interface CurrencyToken {
  /** Must include its own word boundaries. */
  pattern: string;
  code: string;
  strong: boolean;
  requires: Requirement;
}

const WORD_START = '(?<![A-Z])';
const WORD_END = '(?![A-Z])';
const letters = (pattern: string) => `${WORD_START}${pattern}${WORD_END}`;

const ISO_CODES = [
  'EUR', 'USD', 'GBP', 'NGN', 'TRY', 'CHF', 'CAD', 'AUD', 'NZD', 'JPY', 'CNY',
  'INR', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'RON', 'BGN', 'ZAR', 'KES',
  'GHS', 'AED', 'SAR', 'BRL', 'MXN', 'SGD', 'HKD', 'ILS', 'EGP', 'MAD', 'THB',
  'KRW', 'UAH',
] as const; // prettier-ignore

/** Most specific first: the first match wins, so `US$` is never read as `$`. */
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
const ANY_TOKEN = new RegExp(TOKEN_ALTERNATION, 'g');
const TOKEN_BEFORE = new RegExp(`(?:${TOKEN_ALTERNATION})[\\s*]?$`);
const TOKEN_AFTER = new RegExp(`^[\\s*]?(?:${TOKEN_ALTERNATION})`);
const EXACT = TOKENS.map((t) => ({
  token: t,
  re: new RegExp(`^(?:${t.pattern})$`),
}));

/** Nigerian receipts print `N` when the `₦` glyph is missing. */
const NAIRA_LETTER_BEFORE = /(?<![A-Z])N$/;
const NAIRA_AMOUNT = /^\d{1,3}(?:,\d{3})*\.\d{2}$/;

const DECIMAL_AFTER = /^[\s*]?\d[\d.,' ]*[.,]\d{2}(?!\d)/;
const DECIMAL_BEFORE = /\d[.,]\d{2}[\s*]?$/;
const NUMBER_AFTER = /^[\s*]?\d/;
const NUMBER_BEFORE = /\d[\s*]?$/;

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

export function currencyTouching(
  norm: string,
  start: number,
  end: number
): CurrencyMention | undefined {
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
