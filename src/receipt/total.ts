import { compareDecimal, isZero, signedValue, type Amount } from './amounts';
import type { LineFacts } from './facts';
import { classifyLabel, type Label } from './labels';
import { sourceOf, type Line } from './lines';
import { pickBest, pickHighestScore, SCORES, withOcr } from './scoring';
import { blankOutCurrencies } from './currency';
import { countLetters } from './text';
import type { ReceiptField } from './types';

/** The total and where it came from. */
export interface TotalPick {
  field: ReceiptField;
  /** The amount itself — its own currency decides the receipt's currency. */
  amount: Amount;
  lineIndices: number[];
}

interface Candidate {
  amount: Amount;
  score: number;
  lines: Line[];
}

/**
 * Finds the amount paid: the amount after the strongest total label
 * ("GRAND TOTAL" > "TOTAL" > "AMOUNT"), on the same line or the next one.
 * When nothing is labelled, falls back to the largest amount, with low
 * confidence.
 */
export function findTotal(facts: readonly LineFacts[]): TotalPick | undefined {
  const timesSeen = countPositiveValues(facts);
  const candidates = facts.flatMap((_, i) => totalCandidates(facts, i));
  const best = pickHighestScore(
    candidates
      .filter((c) => !isZero(c.amount.value))
      .map((c) => ({ ...c, score: c.score + repeatBonus(c.amount, timesSeen) }))
  );
  if (best) {
    return toPick(best, Math.min(SCORES.total.max, best.score));
  }
  return largestAmount(facts, timesSeen);
}

/** Candidates from one line: its labelled amounts, or — for a bare label — the next line's amount. */
function totalCandidates(facts: readonly LineFacts[], i: number): Candidate[] {
  const fact = facts[i]!;
  if (fact.amounts.length === 0) {
    const next = amountOnNextLines(facts, i);
    return next ? [next] : [];
  }
  const candidates: Candidate[] = [];
  for (const run of labelledRuns(fact, true)) {
    const amount = lineTotalOf(run.amounts);
    if (run.label.kind === 'total' && amount) {
      const integerFactor = amount.hasDecimals ? 1 : SCORES.total.integerAmount;
      candidates.push({
        amount,
        score: run.label.strength * integerFactor,
        lines: [fact.line],
      });
    }
  }
  return candidates;
}

/**
 * "TOTAL" alone on its line, the amount on one of the next two lines —
 * common on narrow receipts.
 */
function amountOnNextLines(
  facts: readonly LineFacts[],
  i: number
): Candidate | undefined {
  const label = classifyLabel(facts[i]!.line.norm);
  if (label.kind !== 'total') {
    return undefined;
  }
  for (const next of facts.slice(i + 1, i + 3)) {
    const nextLabel = classifyLabel(next.line.norm);
    if (nextLabel.kind === 'excluded' || nextLabel.kind === 'total') {
      return undefined;
    }
    const amount = lineTotalOf(next.amounts);
    if (amount) {
      const factor = hasOtherWords(next)
        ? SCORES.total.amountOnNextLabelledLine
        : SCORES.total.amountOnNextLine;
      return {
        amount,
        score: label.strength * factor,
        lines: [facts[i]!.line, next.line],
      };
    }
  }
  return undefined;
}

/** True when the line has words besides its amounts and currencies. */
function hasOtherWords(fact: LineFacts): boolean {
  const withoutCurrencies = blankOutCurrencies(fact.line.norm);
  return countLetters(withoutCurrencies) >= 3;
}

/** A label and the amounts that follow it on a line. */
interface Run {
  label: Label;
  amounts: Amount[];
}

/**
 * Splits a line into labelled runs, so "Total: 12.00 Tip: 2.00" yields a
 * total run and a tip run. An amount without words in front of it ("SUMME
 * 12,40 12,40", "TOTAL 23.47 EUR / 45.90 BGN") joins the previous run.
 */
function labelledRuns(fact: LineFacts, countsExclude: boolean): Run[] {
  const runs: Run[] = [];
  let previousEnd = 0;
  for (const amount of fact.amounts) {
    const words = fact.line.norm.slice(previousEnd, amount.start);
    previousEnd = amount.end;
    const label = classifyLabel(words, countsExclude);
    const current = runs[runs.length - 1];
    if (label.kind === 'none' && current) {
      current.amounts.push(amount);
    } else {
      runs.push({ label, amounts: [amount] });
    }
  }
  return runs;
}

/**
 * The amount of a total run: the last one in the same currency as the first,
 * skipping arithmetic terms. "TOTAL 3 x 4.00 12.00" → 12.00;
 * "TOTAL 23.47 EUR / 45.90 BGN" → 23.47 EUR; "TOTAL 12,00 - 2,00" → 12.00.
 */
function lineTotalOf(amounts: readonly Amount[]): Amount | undefined {
  const terms = amounts.filter((a) => !a.isOperand);
  const currency = terms[0]?.currency?.code;
  return [...terms]
    .reverse()
    .find((a) => !a.currency || !currency || a.currency.code === currency);
}

/** No total label anywhere: the largest positive amount not on a subtotal/tax/change/… line. */
function largestAmount(
  facts: readonly LineFacts[],
  timesSeen: ReadonlyMap<string, number>
): TotalPick | undefined {
  const candidates = facts.flatMap((fact) =>
    labelledRuns(fact, false)
      .filter((run) => run.label.kind !== 'excluded')
      .flatMap((run) => run.amounts)
      .filter((a) => !a.negative && a.hasDecimals && !isZero(a.value))
      .map((amount) => ({ amount, line: fact.line }))
  );
  const best = pickBest(candidates, (a, b) =>
    compareDecimal(a.amount.value, b.amount.value)
  );
  if (!best) {
    return undefined;
  }
  const repeated = (timesSeen.get(best.amount.value) ?? 0) > 1;
  const score =
    SCORES.total.largestAmountFallback +
    (repeated ? SCORES.total.fallbackRepeatedValueBonus : 0);
  return toPick({ amount: best.amount, score, lines: [best.line] }, score);
}

/** How often each positive value appears — the total usually repeats on the payment line. */
function countPositiveValues(facts: readonly LineFacts[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const fact of facts) {
    for (const a of fact.amounts) {
      if (!a.negative) {
        counts.set(a.value, (counts.get(a.value) ?? 0) + 1);
      }
    }
  }
  return counts;
}

function repeatBonus(
  amount: Amount,
  timesSeen: ReadonlyMap<string, number>
): number {
  return !amount.negative && (timesSeen.get(amount.value) ?? 0) > 1
    ? SCORES.total.repeatedValueBonus
    : 0;
}

function toPick(candidate: Candidate, score: number): TotalPick {
  return {
    field: {
      value: signedValue(candidate.amount),
      confidence: withOcr(score, candidate.lines),
      sources: candidate.lines.map(sourceOf),
    },
    amount: candidate.amount,
    lineIndices: candidate.lines.map((l) => l.index),
  };
}
