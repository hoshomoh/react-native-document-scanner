import { blankOutCurrencies } from './currency';
import {
  COUNT_WORDS,
  NET_PREFIX_WORDS,
  NOT_TOTAL_WORDS,
  TAX_INCLUDED_WORDS,
  TAX_WORDS,
  TOTAL_MEDIUM_WORDS,
  TOTAL_STRONG_WORDS,
  TOTAL_WEAK_WORDS,
  wordsRe,
} from './keywords';
import { SCORES } from './scoring';
import { countLetters } from './text';

const TOTAL_STRONG = wordsRe(TOTAL_STRONG_WORDS);
const TOTAL_MEDIUM = wordsRe(TOTAL_MEDIUM_WORDS);
const TOTAL_WEAK = wordsRe(TOTAL_WEAK_WORDS);
const NOT_TOTAL = wordsRe(NOT_TOTAL_WORDS);
const COUNT = wordsRe(COUNT_WORDS);
const NET_PREFIX = wordsRe(NET_PREFIX_WORDS, { prefix: true });
const TAX_INCLUDED = wordsRe(TAX_INCLUDED_WORDS);
const TAX = wordsRe(TAX_WORDS);
const TAX_ALL = wordsRe(TAX_WORDS, { flags: 'g' });
/** Every word that labels an amount line, for checking whether a line is only labels. */
const AMOUNT_LABELS_ALL = wordsRe(
  [
    ...TOTAL_STRONG_WORDS,
    ...TOTAL_MEDIUM_WORDS,
    ...TOTAL_WEAK_WORDS,
    ...NOT_TOTAL_WORDS,
    ...COUNT_WORDS,
  ],
  { flags: 'g' }
);

/** How the words in front of an amount relate to the total. */
export type Label =
  /** No words (only punctuation or currency): belongs to the previous label. */
  | { kind: 'none' }
  /** A total label, with its strength. */
  | { kind: 'total'; strength: number }
  /** A label whose amount is never the total (subtotal, tax, change, tip, …). */
  | { kind: 'excluded' }
  /** Any other words (an item name). */
  | { kind: 'other' };

/**
 * Classifies the words in front of an amount.
 * @param countsExclude  Item-count words ("ITEMS 3") exclude the amount. On
 *   for labelled totals; off for the largest-amount fallback, where product
 *   lines such as "Item 5,00" must still count.
 */
export function classifyLabel(norm: string, countsExclude = true): Label {
  const words = blankOutCurrencies(norm);
  if (countLetters(words) === 0) {
    return { kind: 'none' };
  }
  if (isExcluded(words, countsExclude)) {
    return { kind: 'excluded' };
  }
  const strength = totalStrength(words);
  return strength > 0 ? { kind: 'total', strength } : { kind: 'other' };
}

/** How strongly the words announce the total (0 when they don't). */
export function totalStrength(norm: string): number {
  if (TOTAL_STRONG.test(norm)) {
    return SCORES.total.strongLabel;
  }
  if (TOTAL_MEDIUM.test(norm)) {
    return SCORES.total.mediumLabel;
  }
  if (TOTAL_WEAK.test(norm)) {
    return SCORES.total.weakLabel;
  }
  return 0;
}

/**
 * True for a line that only labels an amount ("Total items: 3", "TOTAL",
 * "EUR") — never a shop name. Shop names that merely contain such a word
 * ("TOTAL WINE & MORE", "THE SPORTS BAR") are not matched: they have other
 * words and no digits or colon.
 */
export function isAmountLabelLine(norm: string): boolean {
  const labelled =
    totalStrength(norm) > 0 || NOT_TOTAL.test(norm) || COUNT.test(norm);
  const rest = blankOutCurrencies(norm).replace(AMOUNT_LABELS_ALL, ' ');
  const onlyLabels = countLetters(rest) === 0;
  return onlyLabels || (labelled && /[\d:]/.test(norm));
}

/**
 * True when the amount after these words can't be the total: subtotal,
 * tax, change, tip, tendered cash, discount, net amount or item count.
 */
function isExcluded(words: string, countsExclude: boolean): boolean {
  if (NET_PREFIX.test(words)) {
    return true;
  }
  if (countsExclude && COUNT.test(words)) {
    return true;
  }
  if (!NOT_TOTAL.test(words)) {
    return false;
  }
  // "Total inkl. MwSt", "Total after tax", "TOTAL (IVA incluido)": the tax word
  // alone doesn't exclude a total whose tax is included.
  if (TAX_INCLUDED.test(words) && TAX.test(words)) {
    return NOT_TOTAL.test(words.replace(TAX_ALL, ' '));
  }
  return true;
}
