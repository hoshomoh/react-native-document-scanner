import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';

import { reconstructText } from '../textReconstructor';
import type { ScanMetadata, TextBlock } from '../NativeDocumentScanner';

interface FixtureOptions {
  lineWidth?: number;
  minConfidence?: number | null;
  rowGroupingFactor?: number;
}

interface Fixture {
  _comment?: string;
  description: string;
  metadata: ScanMetadata;
  text?: string;
  blocks: TextBlock[];
  options?: FixtureOptions;
  expected?: string | null;
}

const FIXTURES_DIR = join(__dirname, '..', '__fixtures__');

const fixtureFiles = existsSync(FIXTURES_DIR)
  ? readdirSync(FIXTURES_DIR)
      .filter((f) => f.endsWith('.json') && f !== 'template.json')
      .sort()
  : [];

if (fixtureFiles.length === 0) {
  it.todo(
    'No fixture files yet — paste real OCR output into src/__fixtures__/<name>.json'
  );
} else {
  describe('reconstructText', () => {
    test.each(fixtureFiles)('%s', (filename) => {
      const fixture: Fixture = JSON.parse(
        readFileSync(join(FIXTURES_DIR, filename), 'utf-8')
      );

      const { lineWidth, minConfidence, rowGroupingFactor } =
        fixture.options ?? {};

      const result = reconstructText(
        {
          metadata: fixture.metadata,
          blocks: fixture.blocks,
          text: fixture.text,
        },
        {
          lineWidth: lineWidth ?? 56,
          minConfidence: minConfidence ?? undefined,
          rowGroupingFactor,
        }
      );

      if (fixture.expected != null) {
        expect(result).toBe(fixture.expected);
      } else {
        expect(result).toMatchSnapshot();
      }
    });
  });
}
