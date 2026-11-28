import type { TextBlock } from '../NativeDocumentScanner';
import { mean } from './scoring';
import { collapseWhitespace, normalize } from './text';
import type { ReceiptFieldSource, ReceiptInput } from './types';

export interface Line {
  text: string;
  /** Same length as `text`, so ranges found in one apply to the other. */
  norm: string;
  index: number;
  blockIndices: number[];
  ocrConfidence?: number;
  /** Fraction of the page height. */
  height?: number;
  /** Fraction of the page height. */
  top?: number;
}

export function buildLines(input: ReceiptInput): Line[] {
  if (typeof input === 'string') {
    return linesFromText(input);
  }
  const fromBlocks = linesFromBlocks(input.blocks ?? []);
  return fromBlocks.length > 0 ? fromBlocks : linesFromText(input.text ?? '');
}

export function sourceOf(line: Line): ReceiptFieldSource {
  return {
    text: line.text,
    lineIndex: line.index,
    blockIndices: line.blockIndices,
  };
}

function makeLine(
  text: string,
  index: number,
  details: Omit<Line, 'text' | 'norm' | 'index'> = { blockIndices: [] }
): Line {
  const collapsed = collapseWhitespace(text);
  return { text: collapsed, norm: normalize(collapsed), index, ...details };
}

function linesFromText(text: string): Line[] {
  const lines: Line[] = [];
  for (const raw of text.split(/\r?\n/)) {
    if (raw.trim().length > 0) {
      lines.push(makeLine(raw, lines.length));
    }
  }
  return lines;
}

const LAYOUT = {
  sameRowCenterDistance: 0.5,
  maxSideBySideOverlap: 0.3,
  rowsToCompare: 4,
} as const;

interface Piece {
  text: string;
  blockIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  confidence?: number;
}

interface Row {
  pieces: Piece[];
  centerY: number;
  height: number;
}

function linesFromBlocks(blocks: readonly TextBlock[]): Line[] {
  const pieces = splitIntoPieces(blocks).sort(
    (a, b) => centerOf(a) - centerOf(b)
  );
  const rows: Row[] = [];
  for (const piece of pieces) {
    const row = findRowFor(piece, rows);
    if (row) {
      addToRow(row, piece);
    } else {
      rows.push({
        pieces: [piece],
        centerY: centerOf(piece),
        height: piece.height,
      });
    }
  }
  return rows
    .sort((a, b) => a.centerY - b.centerY)
    .map((row, index) => rowToLine(row, index));
}

/** iOS 26 blocks are paragraphs of several lines. */
function splitIntoPieces(blocks: readonly TextBlock[]): Piece[] {
  const pieces: Piece[] = [];
  blocks.forEach((block, blockIndex) => {
    if (!block || typeof block.text !== 'string' || !block.frame) {
      return;
    }
    const parts = block.text.split(/\r?\n/).filter((p) => p.trim().length > 0);
    const height = block.frame.height / Math.max(1, parts.length);
    parts.forEach((text, i) => {
      pieces.push({
        text,
        blockIndex,
        x: block.frame.x,
        y: block.frame.y + i * height,
        width: block.frame.width,
        height,
        confidence: block.confidence,
      });
    });
  });
  return pieces;
}

function centerOf(piece: Piece): number {
  return piece.y + piece.height / 2;
}

function findRowFor(piece: Piece, rows: readonly Row[]): Row | undefined {
  const oldest = Math.max(0, rows.length - LAYOUT.rowsToCompare);
  for (let i = rows.length - 1; i >= oldest; i--) {
    const row = rows[i]!;
    const sameHeightBand =
      Math.abs(centerOf(piece) - row.centerY) <=
      LAYOUT.sameRowCenterDistance * Math.min(piece.height, row.height);
    if (sameHeightBand && !row.pieces.some((q) => stacked(piece, q))) {
      return row;
    }
  }
  return undefined;
}

function stacked(a: Piece, b: Piece): boolean {
  const overlap = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  return overlap > LAYOUT.maxSideBySideOverlap * Math.min(a.width, b.width);
}

function addToRow(row: Row, piece: Piece): void {
  row.pieces.push(piece);
  const n = row.pieces.length;
  row.centerY = (row.centerY * (n - 1) + centerOf(piece)) / n;
  row.height = (row.height * (n - 1) + piece.height) / n;
}

function rowToLine(row: Row, index: number): Line {
  const ordered = [...row.pieces].sort((a, b) => a.x - b.x);
  const blockIndices = [...new Set(ordered.map((p) => p.blockIndex))];
  return makeLine(ordered.map((p) => p.text).join(' '), index, {
    blockIndices,
    ocrConfidence: mean(ordered.map((p) => p.confidence)),
    height: Math.max(...ordered.map((p) => p.height)),
    top: Math.min(...ordered.map((p) => p.y)),
  });
}
