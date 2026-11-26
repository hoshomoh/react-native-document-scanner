import { findAmounts, type Amount } from './amounts';
import { currenciesIn, type CurrencyMention } from './currency';
import {
  findDates,
  findTimes,
  rangesOf,
  type DateMatch,
  type TimeMatch,
} from './dates';
import type { Line } from './lines';
import { blankOut } from './text';

/** Everything found on one line, computed once and shared by every field finder. */
export interface LineFacts {
  line: Line;
  dates: DateMatch[];
  times: TimeMatch[];
  amounts: Amount[];
  currencies: CurrencyMention[];
}

/**
 * Reads a line in order — dates, then times (with dates blanked out), then
 * amounts (with dates and times blanked out) — so digits are never claimed
 * twice: `22.11.2026` is not also the amount `22.11`.
 */
export function analyzeLine(line: Line): LineFacts {
  const dates = findDates(line.norm);
  const times = findTimes(blankOut(line.norm, rangesOf(dates)));
  const amounts = findAmounts(line.norm, [
    ...rangesOf(dates),
    ...rangesOf(times),
  ]);
  return { line, dates, times, amounts, currencies: currenciesIn(line.norm) };
}
