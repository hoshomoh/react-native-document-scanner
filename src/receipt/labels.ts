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

export type Label =
  /** The amount joins the previous label's run. */
  | { kind: 'none' }
  | { kind: 'total'; strength: number }
  | { kind: 'excluded' }
  | { kind: 'other' };

/**
 * @param countsExclude Off for the largest-amount fallback, where `Item 5,00`
 *   is a product line.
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

/** Shop names such as `TOTAL WINE & MORE` pass: other words, no digit or colon. */
export function isAmountLabelLine(norm: string): boolean {
  const labelled =
    totalStrength(norm) > 0 || NOT_TOTAL.test(norm) || COUNT.test(norm);
  const rest = blankOutCurrencies(norm).replace(AMOUNT_LABELS_ALL, ' ');
  const onlyLabels = countLetters(rest) === 0;
  return onlyLabels || (labelled && /[\d:]/.test(norm));
}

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
  if (TAX_INCLUDED.test(words) && TAX.test(words)) {
    return NOT_TOTAL.test(words.replace(TAX_ALL, ' '));
  }
  return true;
}
