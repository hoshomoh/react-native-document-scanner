import type { CurrencyMention } from './currency';
import type { LineFacts } from './facts';
import { sourceOf } from './lines';
import { SCORES, withOcr } from './scoring';
import type { TotalPick } from './total';
import type { ReceiptField } from './types';

/** The receipt's currency and whether it was printed unambiguously. */
export interface CurrencyPick {
  field: ReceiptField;
  strong: boolean;
}

interface Hit extends CurrencyMention {
  lineIndex: number;
}

/**
 * Finds the receipt's currency, preferring (in order): the currency printed
 * next to the total amount, one on the total's line(s), one near the total,
 * and the most frequent one.
 */
export function findCurrency(
  facts: readonly LineFacts[],
  total: TotalPick | undefined
): CurrencyPick | undefined {
  const hits = currencyHits(facts);
  if (hits.length === 0) {
    return undefined;
  }
  if (total?.amount.currency) {
    const lineIndex = total.lineIndices[total.lineIndices.length - 1]!;
    return pick(
      { ...total.amount.currency, lineIndex },
      SCORES.currency.onTotalAmount,
      facts
    );
  }
  if (total) {
    const onTotal = hits.find((h) => total.lineIndices.includes(h.lineIndex));
    if (onTotal) {
      return pick(onTotal, SCORES.currency.onTotalLine, facts);
    }
    const near = hits.find((h) =>
      total.lineIndices.some(
        (t) => Math.abs(t - h.lineIndex) <= SCORES.currency.nearTotalLines
      )
    );
    if (near) {
      return pick(near, SCORES.currency.nearTotal, facts);
    }
  }
  return mostFrequent(hits, facts);
}

/** Every currency mention, by line. Amount-touching mentions (e.g. `N` for ₦) count when the line has no other. */
function currencyHits(facts: readonly LineFacts[]): Hit[] {
  return facts.flatMap((fact, lineIndex) => {
    const onLine = fact.currencies.map((c) => ({ ...c, lineIndex }));
    if (onLine.length > 0) {
      return onLine;
    }
    return fact.amounts
      .filter((a) => a.currency)
      .slice(0, 1)
      .map((a) => ({ ...a.currency!, lineIndex }));
  });
}

function pick(
  hit: Hit,
  score: number,
  facts: readonly LineFacts[]
): CurrencyPick {
  const line = facts[hit.lineIndex]!.line;
  const adjusted = hit.strong ? score : score - SCORES.currency.weakMention;
  return {
    field: {
      value: hit.code,
      confidence: withOcr(adjusted, [line]),
      sources: [sourceOf(line)],
    },
    strong: hit.strong,
  };
}

/** The most frequent code (ties: the first seen), less confident when several currencies appear. */
function mostFrequent(
  hits: readonly Hit[],
  facts: readonly LineFacts[]
): CurrencyPick {
  const byCode = new Map<string, Hit[]>();
  for (const h of hits) {
    byCode.set(h.code, [...(byCode.get(h.code) ?? []), h]);
  }
  const [, best] = [...byCode].reduce((a, b) =>
    b[1].length > a[1].length ? b : a
  );
  const first = best[0]!;
  const strong = best.some((h) => h.strong);
  const repeatBonus = Math.min(
    SCORES.currency.maxRepeatBonus,
    best.length * SCORES.currency.perRepeat
  );
  const conflict = byCode.size > 1 ? SCORES.currency.conflictingCurrencies : 0;
  const base =
    SCORES.currency.mostFrequent +
    repeatBonus -
    conflict -
    (strong ? 0 : SCORES.currency.weakMention);
  const lines = [...new Set(best.map((h) => h.lineIndex))].map(
    (i) => facts[i]!.line
  );
  return {
    field: {
      value: first.code,
      confidence: withOcr(base, lines),
      sources: lines.map(sourceOf),
    },
    strong,
  };
}
