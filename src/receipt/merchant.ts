import type { LineFacts } from './facts';
import {
  NOT_MERCHANT_WORDS,
  STREET_SUFFIXES,
  STREET_WORDS,
  wordsPattern,
  wordsRe,
} from './keywords';
import { isAmountLabelLine } from './labels';
import { sourceOf, type Line } from './lines';
import { clamp01, SCORES, withOcr } from './scoring';
import { countLetters, normalize } from './text';
import type { ReceiptField } from './types';

const NOT_MERCHANT = wordsRe(NOT_MERCHANT_WORDS);
const ADDRESS = new RegExp(
  `(?:${wordsPattern(STREET_SUFFIXES)})(?![A-Z])|(?<![A-Z])(?:${wordsPattern(STREET_WORDS)})(?![A-Z])`
);
/** German street names: an address even without a house number ("Beilsteiner Str."). */
const STREET = /(?:STRASSE|STRAẞE|STR\.)(?![A-Z])|(?<![A-Z])STR(?![A-Z])/;
/** "10115 Berlin", "CA 95815", "SW1A 1AA". */
const POSTCODE =
  /^\d{4,5} [A-Z]|(?<![A-Z])[A-Z]{2} \d{5}(?:-\d{4})?(?!\d)|(?<![A-Z])[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}(?![A-Z])/;
const WEB_OR_EMAIL = /@|\.(COM|DE|FR|ES|CO\.UK|UK|NET|ORG|TR|NG)(?![A-Z])/;
const RECEIPT_NUMBER = /#\s*\d|[A-Z]#/;
/** Clock-like text, even when it is not a valid time ("0:30 PM"). */
const CLOCK = /(?<!\d)\d{1,2}:\d{2}(?!\d)/;
/** Store numbers after the name: "#1234", "Store 0042", "Filiale Nr. 12". */
const STORE_NUMBER_SUFFIX =
  /\s*(?:#\s*\d+|(?<![A-Za-z])(?:store|filiale|branch|magasin|tienda|sube|şube)\s*(?:no\.?|nr\.?)?\s*#?\s*\d+)\s*$/i;
const DECORATION = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}.)'’]+$/gu;

/**
 * Finds the shop name: the first plausible line near the top. With blocks,
 * a clearly taller line just below (a logo-sized name under a slogan) wins.
 */
export function findMerchant(
  facts: readonly LineFacts[]
): ReceiptField | undefined {
  const candidates = headerLines(facts).filter((f) => !isNotMerchant(f));
  const first = candidates[0];
  if (!first) {
    return undefined;
  }
  const fromBlocks = first.line.height !== undefined;
  return fromBlocks
    ? mostProminent(
        candidates.map((f) => f.line),
        facts
      )
    : {
        value: merchantName(first.line.text),
        confidence:
          first.line.index === 0
            ? SCORES.merchant.firstLine
            : SCORES.merchant.laterLine,
        sources: [sourceOf(first.line)],
      };
}

/** Lines in the top part of the receipt — measured on the text itself, not the photo. */
function headerLines(facts: readonly LineFacts[]): readonly LineFacts[] {
  const lines = facts.map((f) => f.line);
  const geometry = lines.every(
    (l) => l.top !== undefined && l.height !== undefined
  );
  if (geometry && lines.length > 0) {
    const top = Math.min(...lines.map((l) => l.top!));
    const bottom = Math.max(...lines.map((l) => l.top! + l.height!));
    const limit = top + SCORES.merchant.topShareOfReceipt * (bottom - top);
    return facts.filter((f) => f.line.top! < limit);
  }
  const count = Math.max(
    SCORES.merchant.minTopLines,
    Math.ceil(lines.length * SCORES.merchant.topShareOfLines)
  );
  return facts.slice(0, count);
}

function mostProminent(
  candidates: readonly Line[],
  facts: readonly LineFacts[]
): ReceiptField {
  const typical = medianHeight(facts);
  let picked = candidates[0]!;
  for (const other of candidates.slice(
    1,
    1 + SCORES.merchant.tallerLookahead
  )) {
    if (
      (other.height ?? 0) >=
      SCORES.merchant.tallerFactor * (picked.height ?? typical)
    ) {
      picked = other;
    }
  }
  const prominence = (picked.height ?? typical) / typical;
  const score =
    SCORES.merchant.base +
    SCORES.merchant.prominenceBonus * clamp01(prominence - 1);
  return {
    value: merchantName(picked.text),
    confidence: withOcr(score, [picked]),
    sources: [sourceOf(picked)],
  };
}

function medianHeight(facts: readonly LineFacts[]): number {
  const heights = facts
    .map((f) => f.line.height ?? 0)
    .filter((h) => h > 0)
    .sort((a, b) => a - b);
  return heights[Math.floor(heights.length / 2)] ?? 0.01;
}

/** The shop name without decoration or store numbers: "*** CORNER SHOP #1234 ***" → "CORNER SHOP". */
function merchantName(text: string): string {
  return stripDecoration(
    stripDecoration(text).replace(STORE_NUMBER_SUFFIX, '')
  );
}

function stripDecoration(text: string): string {
  return text.replace(DECORATION, '').trim();
}

/** Lines that can't be the shop name: amounts, dates, times, addresses, contact details, labels, … */
function isNotMerchant(fact: LineFacts): boolean {
  const name = merchantName(fact.line.text);
  const letters = countLetters(name);
  const digits = name.replace(/\D/g, '').length;
  const norm = fact.line.norm;
  return (
    letters < 2 ||
    digits > letters ||
    fact.amounts.length > 0 ||
    fact.dates.length > 0 ||
    fact.times.length > 0 ||
    CLOCK.test(norm) ||
    isAmountLabelLine(norm) ||
    WEB_OR_EMAIL.test(norm) ||
    RECEIPT_NUMBER.test(normalize(name)) ||
    NOT_MERCHANT.test(norm) ||
    STREET.test(norm) ||
    (/\d/.test(norm) && ADDRESS.test(norm)) ||
    POSTCODE.test(norm)
  );
}
