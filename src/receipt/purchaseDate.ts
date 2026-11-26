import { resolveDate } from './dates';
import type { LineFacts } from './facts';
import {
  DATE_LABEL_WORDS,
  DATE_PENALTY_WORDS,
  TIME_LABEL_WORDS,
  US_STATES,
  wordsRe,
} from './keywords';
import { sourceOf, type Line } from './lines';
import { pickHighestScore, SCORES, withOcr } from './scoring';
import type { CurrencyPick } from './receiptCurrency';
import type { DateOrder, ReceiptField } from './types';

const DATE_LABEL = wordsRe(DATE_LABEL_WORDS);
/** French "le 22/11/2026" — only a label directly in front of the date. */
const LE_BEFORE = /(?<![A-Z])LE\s*$/;
const DATE_PENALTY = wordsRe(DATE_PENALTY_WORDS);
const TIME_LABEL = wordsRe(TIME_LABEL_WORDS);
const US_ZIP = new RegExp(
  `(?<![A-Z])(?:${US_STATES.join('|')}) \\d{5}(?:-\\d{4})?(?!\\d)`
);
const US_PHONE = /\(\d{3}\)\s?\d{3}-\d{4}/;

/** The purchase date and the line it is on (the time is looked for nearby). */
export interface DatePick {
  field: ReceiptField;
  lineIndex: number;
}

/**
 * True when ambiguous dates should be read month-first: the receipt is in US
 * dollars, either named explicitly (`USD`, `US$`) or as a bare `$` alongside
 * a US address or phone number. A bare `$` alone is not enough — Canada,
 * Australia and Mexico print it too, with day-first dates.
 */
export function readsMonthFirst(
  currency: CurrencyPick | undefined,
  facts: readonly LineFacts[]
): boolean {
  if (currency?.field.value !== 'USD') {
    return false;
  }
  return currency.strong || facts.some((f) => isUsContactLine(f.line));
}

function isUsContactLine(line: Line): boolean {
  return US_ZIP.test(line.norm) || US_PHONE.test(line.text);
}

/**
 * Finds the purchase date. Dates labelled "Datum"/"Date"/"Fecha"/"Tarih"/
 * "le …" score highest; dates after "return by", "valid until", "best
 * before", … are penalised, even on a labelled line.
 */
export function findPurchaseDate(
  facts: readonly LineFacts[],
  order: DateOrder | undefined,
  monthFirst: boolean
): DatePick | undefined {
  const found = facts.flatMap((fact) =>
    fact.dates.flatMap((match, i) => {
      const resolved = resolveDate(match, order, monthFirst);
      if (!resolved) {
        return [];
      }
      // Words between the previous date (or the line start) and this one.
      const previousEnd = i > 0 ? fact.dates[i - 1]!.end : 0;
      const context = fact.line.norm.slice(previousEnd, match.start);
      return [
        { fact, iso: resolved.iso, ambiguous: resolved.ambiguous, context },
      ];
    })
  );
  const timesSeen = new Map<string, number>();
  for (const d of found) {
    timesSeen.set(d.iso, (timesSeen.get(d.iso) ?? 0) + 1);
  }

  const scored = found.map((d) => {
    const labelled = DATE_LABEL.test(d.context) || LE_BEFORE.test(d.context);
    let score: number = labelled
      ? SCORES.date.labelled
      : d.fact.times.length > 0
        ? SCORES.date.nextToTime
        : SCORES.date.plain;
    if (DATE_PENALTY.test(d.context)) {
      score *= SCORES.date.notPurchaseDate;
    }
    if (d.ambiguous && !order) {
      score *= SCORES.date.ambiguousOrder;
    }
    if ((timesSeen.get(d.iso) ?? 0) > 1) {
      score = Math.min(SCORES.date.max, score + SCORES.date.repeatedValueBonus);
    }
    return { ...d, score };
  });

  const best = pickHighestScore(scored);
  if (!best) {
    return undefined;
  }
  return {
    field: {
      value: best.iso,
      confidence: withOcr(best.score, [best.fact.line]),
      sources: [sourceOf(best.fact.line)],
    },
    lineIndex: best.fact.line.index,
  };
}

/** Finds the purchase time: a labelled time, or the one on/next to the date's line. */
export function findPurchaseTime(
  facts: readonly LineFacts[],
  dateLine: number | undefined
): ReceiptField | undefined {
  const scored = facts
    .filter((f) => f.times.length > 0)
    .map((f) => ({ fact: f, score: timeScore(f, dateLine) }));
  const best = pickHighestScore(scored);
  if (!best) {
    return undefined;
  }
  return {
    value: best.fact.times[0]!.value,
    confidence: withOcr(best.score, [best.fact.line]),
    sources: [sourceOf(best.fact.line)],
  };
}

function timeScore(fact: LineFacts, dateLine: number | undefined): number {
  const index = fact.line.index;
  if (TIME_LABEL.test(fact.line.norm)) {
    return SCORES.time.labelled;
  }
  if (dateLine === undefined) {
    return SCORES.time.plain;
  }
  if (index === dateLine) {
    return SCORES.time.onDateLine;
  }
  return Math.abs(index - dateLine) <= 1
    ? SCORES.time.besideDateLine
    : SCORES.time.plain;
}
