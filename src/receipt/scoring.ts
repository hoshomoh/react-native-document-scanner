/** Tuned on `src/__fixtures__`; relative weights, not probabilities. */
export const SCORES = {
  total: {
    strongLabel: 1,
    mediumLabel: 0.88,
    weakLabel: 0.65,
    /** Multiplier. */
    integerAmount: 0.9,
    amountOnNextLine: 0.88,
    amountOnNextLabelledLine: 0.7,
    repeatedValueBonus: 0.05,
    largestAmountFallback: 0.35,
    fallbackRepeatedValueBonus: 0.1,
    max: 0.99,
  },
  currency: {
    onTotalAmount: 0.95,
    onTotalLine: 0.95,
    nearTotal: 0.85,
    nearTotalLines: 2,
    mostFrequent: 0.6,
    perRepeat: 0.05,
    maxRepeatBonus: 0.2,
    /** Subtracted. */
    conflictingCurrencies: 0.15,
    /** Subtracted. */
    weakMention: 0.2,
  },
  merchant: {
    firstLine: 0.7,
    laterLine: 0.6,
    base: 0.6,
    prominenceBonus: 0.3,
    tallerFactor: 1.6,
    tallerLookahead: 2,
    topShareOfReceipt: 0.3,
    topShareOfLines: 0.25,
    minTopLines: 5,
  },
  date: {
    labelled: 0.95,
    nextToTime: 0.85,
    plain: 0.75,
    /** Multiplier. */
    notPurchaseDate: 0.5,
    /** Multiplier. */
    ambiguousOrder: 0.8,
    repeatedValueBonus: 0.03,
    max: 0.99,
  },
  time: {
    labelled: 0.95,
    onDateLine: 0.9,
    besideDateLine: 0.85,
    plain: 0.7,
  },
  ocr: {
    floor: 0.8,
    weight: 0.2,
  },
} as const;

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

export function mean(
  values: ReadonlyArray<number | undefined>
): number | undefined {
  const defined = values.filter((v): v is number => typeof v === 'number');
  if (defined.length === 0) {
    return undefined;
  }
  return defined.reduce((sum, v) => sum + v, 0) / defined.length;
}

export function withOcr(
  score: number,
  lines: ReadonlyArray<{ ocrConfidence?: number }>
): number {
  const ocr = mean(lines.map((l) => l.ocrConfidence));
  const factor =
    ocr === undefined ? 1 : SCORES.ocr.floor + SCORES.ocr.weight * ocr;
  return round2(clamp01(score * factor));
}

/**
 * On a tie the later item wins: receipts repeat information further down (a
 * final total after a provisional one), and the later copy is the settled one.
 */
export function pickBest<T>(
  items: readonly T[],
  compare: (a: T, b: T) => number
): T | undefined {
  let best: T | undefined;
  for (const item of items) {
    if (best === undefined || compare(item, best) >= 0) {
      best = item;
    }
  }
  return best;
}

export function pickHighestScore<T extends { score: number }>(
  items: readonly T[]
): T | undefined {
  return pickBest(items, (a, b) => a.score - b.score);
}
