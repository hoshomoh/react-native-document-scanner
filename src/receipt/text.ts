/** A `[start, end)` character range in a line. */
export type Range = readonly [start: number, end: number];

const foldedChars = new Map<string, string>();

/**
 * Upper-cases a single character and strips its accents (`é` → `E`,
 * `ß` → `ẞ`). Characters whose folded form has a different length
 * (`ﬁ` → `FI`, Hangul → jamo) are kept as they are, so the result always has
 * the same length as the input.
 */
function foldChar(ch: string): string {
  const cached = foldedChars.get(ch);
  if (cached !== undefined) {
    return cached;
  }
  const folded = (ch === 'ß' ? 'ẞ' : ch)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase();
  const result = folded.length === ch.length ? folded : ch;
  foldedChars.set(ch, result);
  return result;
}

/**
 * Upper-cases a string and strips accents, for keyword matching.
 *
 * Length-preserving: a position found in the normalised string points at the
 * same character in the original, so ranges can be shared between the two.
 */
export function normalize(text: string): string {
  let out = '';
  for (const ch of text) {
    out += foldChar(ch);
  }
  return out;
}

/** Collapses runs of whitespace into single spaces and trims the ends. */
export function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Replaces each range with spaces, keeping every other position unchanged. */
export function blankOut(text: string, ranges: readonly Range[]): string {
  if (ranges.length === 0) {
    return text;
  }
  const chars = text.split('');
  for (const [start, end] of ranges) {
    for (let i = start; i < end && i < chars.length; i++) {
      chars[i] = ' ';
    }
  }
  return chars.join('');
}

/** Number of letters (any script) in a string. */
export function countLetters(text: string): number {
  return text.match(/\p{L}/gu)?.length ?? 0;
}
