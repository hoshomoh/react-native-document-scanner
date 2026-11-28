/**
 * The confidence model, in one place. Every field's confidence starts from
 * one of these heuristic scores (how the value was found) and is then scaled
 * by the OCR engine's own confidence for the source lines ({@link withOcr}).
 * The numbers were tuned on the fixtures in `src/__fixtures__`; they are
 * relative weights, not probabilities.
 */
export const SCORES = {
  total: {
    /** "GRAND TOTAL", "ZU ZAHLEN", "TOTAL À PAYER", … */
    strongLabel: 1,
    /** "TOTAL", "SUMME", "TOPLAM", … */
    mediumLabel: 0.88,
    /** "BETRAG", "AMOUNT", … */
    weakLabel: 0.65,
    /** Multiplier for an integer amount (only accepted next to a currency). */
    integerAmount: 0.9,
    /** Label alone on its line, amount alone on the next line. */
    amountOnNextLine: 0.88,
    /** Label alone on its line, amount on the next line next to other words. */
    amountOnNextLabelledLine: 0.7,
    /** Bonus when the same value appears again (e.g. on the card-payment line). */
    repeatedValueBonus: 0.05,
    /** No label found: the largest amount on the receipt. */
    largestAmountFallback: 0.35,
    fallbackRepeatedValueBonus: 0.1,
    max: 0.99,
  },
  currency: {
    /** Printed next to the total amount itself. */
    onTotalAmount: 0.95,
    /** Printed on the total's line(s), not touching the amount. */
    onTotalLine: 0.95,
    /** Printed within `nearTotalLines` lines of the total. */
    nearTotal: 0.85,
    nearTotalLines: 2,
    /** Most frequent currency on the receipt. */
    mostFrequent: 0.6,
    perRepeat: 0.05,
    maxRepeatBonus: 0.2,
    /** Penalty when several different currencies are printed. */
    conflictingCurrencies: 0.15,
    /** Amount subtracted for a weak mention (a bare `$`, `N` for ₦). */
    weakMention: 0.2,
  },
  merchant: {
    /** Plain text: the first candidate line. */
    firstLine: 0.7,
    laterLine: 0.6,
    /** Blocks: base score, plus up to `prominenceBonus` for a large font. */
    base: 0.6,
    prominenceBonus: 0.3,
    /** A later candidate wins when its text is this much taller. */
    tallerFactor: 1.6,
    /** Only the next this-many candidates may win by height. */
    tallerLookahead: 2,
    /** Blocks: candidates must start in the top 30% of the receipt's text. */
    topShareOfReceipt: 0.3,
    /** Plain text: candidates are the first 25% of lines (at least 5). */
    topShareOfLines: 0.25,
    minTopLines: 5,
  },
  date: {
    /** "Datum:", "Date", "Fecha", "Le …" in front of the date. */
    labelled: 0.95,
    /** A time on the same line. */
    nextToTime: 0.85,
    plain: 0.75,
    /** Multiplier after "return by", "valid until", "best before", … */
    notPurchaseDate: 0.5,
    /** Multiplier when day and month could be swapped and no order was given. */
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
    /** A field read from lines with OCR confidence `c` keeps `floor + weight × c` of its score. */
    floor: 0.8,
    weight: 0.2,
  },
} as const;

/** Rounds to two decimals. */
export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Clamps to [0, 1]. */
export function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

/** Arithmetic mean of the defined numbers, or `undefined` when there are none. */
export function mean(
  values: ReadonlyArray<number | undefined>
): number | undefined {
  const defined = values.filter((v): v is number => typeof v === 'number');
  if (defined.length === 0) {
    return undefined;
  }
  return defined.reduce((sum, v) => sum + v, 0) / defined.length;
}

/** Scales a heuristic score by the mean OCR confidence of the source lines. */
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
 * Returns the best item according to `compare` (positive when the first
 * argument is better).
 *
 * Tie-break rule, used for every field: **on a tie the later item wins**.
 * Receipts repeat information further down (a final total after a
 * provisional one, the card slip after the header), and the later copy is
 * the one that was settled.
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

/** `pickBest` by a numeric `score` property. */
export function pickHighestScore<T extends { score: number }>(
  items: readonly T[]
): T | undefined {
  return pickBest(items, (a, b) => a.score - b.score);
}
