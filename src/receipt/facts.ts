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

export interface LineFacts {
  line: Line;
  dates: DateMatch[];
  times: TimeMatch[];
  amounts: Amount[];
  currencies: CurrencyMention[];
}

/** Each step skips earlier matches, so `22.11.2026` is not also the amount `22.11`. */
export function analyzeLine(line: Line): LineFacts {
  const dates = findDates(line.norm);
  const times = findTimes(blankOut(line.norm, rangesOf(dates)));
  const amounts = findAmounts(line.norm, [
    ...rangesOf(dates),
    ...rangesOf(times),
  ]);
  return { line, dates, times, amounts, currencies: currenciesIn(line.norm) };
}
