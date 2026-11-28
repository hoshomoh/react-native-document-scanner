import type { TextBlock, ScanMetadata } from './NativeDocumentScanner';

type ReconstructMode = 'paragraphs' | 'clustered';

const MODE_FACTOR: Record<ReconstructMode, number> = {
  paragraphs: 0.5,
  clustered: 0.4,
};

export interface ReconstructOptions {
  /** Characters. */
  lineWidth?: number;
  minConfidence?: number;
  rowGroupingFactor?: number;
}

/**
 * @example
 * const results = await scanDocuments({ includeText: true });
 * const text = reconstructText(results[0]);
 */
export function reconstructText(
  scanResult: { text?: string; blocks?: TextBlock[]; metadata?: ScanMetadata },
  options: ReconstructOptions = {}
): string {
  const { metadata, blocks = [], text = '' } = scanResult;

  // Native V2 clustering has already column-aligned this text.
  if (
    metadata?.textVersion === 2 &&
    metadata.ocrEngine !== 'RecognizeDocumentsRequest'
  ) {
    if (text) {
      return text.trimEnd();
    }
    return reconstructFromBlocks(blocks, 'clustered', options);
  }

  // RecognizeDocumentsRequest blocks are paragraphs; V1 blocks are lines.
  const mode: ReconstructMode =
    metadata?.ocrEngine === 'RecognizeDocumentsRequest'
      ? 'paragraphs'
      : 'clustered';

  return reconstructFromBlocks(blocks, mode, options);
}

function reconstructFromBlocks(
  blocks: TextBlock[],
  mode: ReconstructMode,
  options: ReconstructOptions
): string {
  const { lineWidth = 56, minConfidence } = options;
  const rowGroupingFactor = options.rowGroupingFactor ?? MODE_FACTOR[mode];

  const filtered =
    minConfidence !== undefined
      ? blocks.filter(
          (b) => b.confidence === undefined || b.confidence >= minConfidence
        )
      : blocks;

  if (filtered.length === 0) {
    return '';
  }

  const heights = filtered.map((b) => b.frame.height).sort((a, b) => a - b);
  const hMid = Math.floor(heights.length / 2);
  const typicalHeight =
    heights.length % 2 === 0
      ? (heights[hMid - 1]! + heights[hMid]!) / 2
      : heights[hMid]!;

  const threshold =
    rowGroupingFactor * (typicalHeight > 0 ? typicalHeight : 0.02);

  const sorted = [...filtered].sort((a, b) => {
    const midA = a.frame.y + a.frame.height / 2;
    const midB = b.frame.y + b.frame.height / 2;
    return midA - midB;
  });

  // A median, not the first block's midY, so blocks on one side of a long
  // line don't drag the row's reference point.
  interface Row {
    blocks: TextBlock[];
    midYs: number[];
    medianMidY: number;
  }

  function computeMedian(values: number[]): number {
    const s = [...values].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 === 0 ? (s[m - 1]! + s[m]!) / 2 : s[m]!;
  }

  const rows: Row[] = [];

  for (const block of sorted) {
    const blockMidY = block.frame.y + block.frame.height / 2;

    let bestRow: Row | null = null;
    let bestDist = Infinity;

    for (const row of rows) {
      const dist = Math.abs(row.medianMidY - blockMidY);
      if (dist < threshold && dist < bestDist) {
        bestDist = dist;
        bestRow = row;
      }
    }

    if (bestRow !== null) {
      bestRow.blocks.push(block);
      bestRow.midYs.push(blockMidY);
      bestRow.medianMidY = computeMedian(bestRow.midYs);
    } else {
      rows.push({
        blocks: [block],
        midYs: [blockMidY],
        medianMidY: blockMidY,
      });
    }
  }

  rows.sort((a, b) => a.medianMidY - b.medianMidY);

  const lines: string[] = [];

  for (const row of rows) {
    const rowBlocks = [...row.blocks].sort((a, b) => a.frame.x - b.frame.x);

    const buf = new Array<string>(lineWidth).fill(' ');
    let cursor = 0;

    for (const block of rowBlocks) {
      const col = Math.max(Math.round(block.frame.x * lineWidth), cursor);

      for (let i = 0; i < block.text.length; i++) {
        const pos = col + i;
        if (pos < lineWidth) {
          buf[pos] = block.text[i]!;
        }
      }

      cursor = col + block.text.length + 1;
    }

    lines.push(buf.join('').trimEnd());
  }

  return lines.join('\n');
}
