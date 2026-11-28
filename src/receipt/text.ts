/** `end` is exclusive. */
export type Range = readonly [start: number, end: number];

const foldedChars = new Map<string, string>();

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

/** Length-preserving, so ranges found here apply to the original. */
export function normalize(text: string): string {
  let out = '';
  for (const ch of text) {
    out += foldChar(ch);
  }
  return out;
}

export function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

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

export function countLetters(text: string): number {
  return text.match(/\p{L}/gu)?.length ?? 0;
}
