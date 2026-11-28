import { Platform } from 'react-native';
import {
  processDocuments,
  scanDocuments,
  parseReceipt,
  isCancelError,
  isScannerError,
  Filter,
  Format,
  OcrEngine,
  ScannerErrorCode,
  DetectedDataType,
  type FilterType,
  type ScanResult,
} from '@hoshomoh/react-native-document-scanner';
import { fixtureUri } from './fixtures';
import {
  TINY_JPEG_BASE64,
  TINY_PDF_DATA_URI,
  TINY_PNG_DATA_URI,
} from './fixtures/data-uri';
import {
  assert,
  assertContains,
  assertEqual,
  assertRejects,
  type TestCase,
} from './runner';

/* Expected values below are exactly what scripts/integration/generate-fixtures.swift draws. */

/** Receipt fixtures are drawn 1000 × 1500 px (`receiptWidth` in the generator). */
const RECEIPT_WIDTH = 1000;
const RECEIPT_HEIGHT = 1500;

/** The invoice PDF is A4 (595 × 842 pt), rendered at 300 dpi → about 2479 × 3508 px. */
const A4_PAGE_WIDTH = 2479;
const A4_PAGE_HEIGHT = 3508;
/** Rounding differs by a pixel between platforms. */
const PIXEL_TOLERANCE = 2;

/** Message both platforms use when refusing remote sources. */
const LOCAL_ONLY_MESSAGE = 'only local sources are read';

const isIOS = Platform.OS === 'ios';
const iosMajor = isIOS ? parseInt(String(Platform.Version), 10) : 0;
/** iOS 26+ runs V2 through RecognizeDocumentsRequest (document structure available). */
const hasDocumentRequest = isIOS && iosMajor >= 26;

const expectedV2Engine = !isIOS
  ? OcrEngine.ML_KIT
  : hasDocumentRequest
    ? OcrEngine.RECOGNIZE_DOCUMENTS_REQUEST
    : OcrEngine.VN_RECOGNIZE_TEXT_REQUEST;
const expectedV1Engine = isIOS
  ? OcrEngine.VN_RECOGNIZE_TEXT_REQUEST
  : OcrEngine.ML_KIT;

const onlyIOS26 = () =>
  hasDocumentRequest ? undefined : 'needs iOS 26+ (RecognizeDocumentsRequest)';
const onlyIOS = () => (isIOS ? undefined : 'iOS only');

/** If scanDocuments() has not settled after this long, the scanner UI is open. */
const SCANNER_OPEN_GRACE_MS = 2000;

function single(results: ScanResult[]): ScanResult {
  assertEqual(results.length, 1, 'result count');
  return results[0]!;
}

function assertFileDetails(r: ScanResult, mimeType: string, ext: string) {
  assert(r.uri?.startsWith('file://'), `uri should be file://, got ${r.uri}`);
  assert(
    r.uri!.endsWith(`.${ext}`),
    `uri should end with .${ext}, got ${r.uri}`
  );
  assertEqual(r.mimeType, mimeType, 'mimeType');
  assert(
    typeof r.size === 'number' && r.size > 1000,
    `size should be > 1000 bytes, got ${r.size}`
  );
  assert(
    typeof r.width === 'number' && r.width > 0,
    `width should be > 0, got ${r.width}`
  );
  assert(
    typeof r.height === 'number' && r.height > 0,
    `height should be > 0, got ${r.height}`
  );
}

function assertBlocks(r: ScanResult, expectConfidence: boolean) {
  const blocks = r.blocks ?? [];
  assert(blocks.length > 0, 'expected text blocks');
  for (const b of blocks) {
    const { x, y, width, height } = b.frame;
    const inUnit = (v: number) => v >= -0.01 && v <= 1.01;
    assert(
      inUnit(x) && inUnit(y) && inUnit(x + width) && inUnit(y + height),
      `block frame out of [0,1]: ${JSON.stringify(b.frame)} (${b.text})`
    );
    if (expectConfidence) {
      assert(
        typeof b.confidence === 'number' &&
          b.confidence > 0 &&
          b.confidence <= 1,
        `block confidence should be in (0,1], got ${b.confidence} (${b.text})`
      );
    }
  }
}

/** Runs receipt assertions; on failure, appends the OCR lines so CI logs show what was read. */
function withOcrContext(r: ScanResult, check: () => void) {
  try {
    check();
  } catch (e) {
    const lines = (r.blocks ?? []).map((b) => b.text).join(' | ');
    throw new Error(`${(e as Error).message} — OCR lines: ${lines}`);
  }
}

function assertUsReceipt(r: ScanResult) {
  assertContains(r.text, 'GREENLEAF MARKET', 'text');
  const receipt = parseReceipt(r);
  withOcrContext(r, () => {
    assertEqual(receipt.total?.value, '46.20', 'receipt.total');
    assertEqual(receipt.currency?.value, 'USD', 'receipt.currency');
    assertEqual(receipt.date?.value, '2026-11-22', 'receipt.date');
    assertEqual(receipt.time?.value, '14:32', 'receipt.time');
    assertContains(receipt.merchant?.value, 'GREENLEAF', 'receipt.merchant');
    assert(
      (receipt.total?.sources[0]?.blockIndices.length ?? 0) > 0,
      'receipt.total should point at source blocks'
    );
  });
}

function assertNear(
  actual: number | undefined,
  expected: number,
  what: string
) {
  assert(
    actual !== undefined && Math.abs(actual - expected) <= PIXEL_TOLERANCE,
    `${what}: expected ≈ ${expected}, got ${actual}`
  );
}

export const TESTS: TestCase[] = [
  {
    name: 'image: OCR, file details, metadata and parseReceipt (US receipt)',
    run: async () => {
      const r = single(
        await processDocuments({ images: [fixtureUri('receiptUs')] })
      );
      assertFileDetails(r, 'image/jpeg', 'jpg');
      assertEqual(r.width, RECEIPT_WIDTH, 'width');
      assertEqual(r.height, RECEIPT_HEIGHT, 'height');
      assertEqual(r.sourceIndex, 0, 'sourceIndex');
      assertEqual(r.pageIndex, 0, 'pageIndex');
      assertEqual(r.metadata?.platform, Platform.OS, 'metadata.platform');
      assertEqual(r.metadata?.textVersion, 2, 'metadata.textVersion');
      assertEqual(
        r.metadata?.ocrEngine,
        expectedV2Engine,
        'metadata.ocrEngine'
      );
      assertBlocks(r, true);
      assertUsReceipt(r);
      assertEqual(r.structure, undefined, 'structure (not requested)');
    },
  },
  {
    name: 'image: EXIF-rotated photo is processed upright',
    run: async () => {
      const r = single(
        await processDocuments({ images: [fixtureUri('receiptUsExifRotated')] })
      );
      // Stored pixels are 1500x1000 with orientation 6; upright output is 1000x1500.
      assertEqual(r.width, RECEIPT_WIDTH, 'width');
      assertEqual(r.height, RECEIPT_HEIGHT, 'height');
      assertUsReceipt(r);
    },
  },
  {
    name: 'image: PNG output and German receipt (1.234,56 EUR, 22.11.2026)',
    run: async () => {
      const r = single(
        await processDocuments({
          images: [fixtureUri('receiptDe')],
          format: Format.PNG,
        })
      );
      assertFileDetails(r, 'image/png', 'png');
      assertContains(r.text, 'SONNENSCHEIN', 'text');
      const receipt = parseReceipt(r);
      withOcrContext(r, () => {
        assertEqual(receipt.total?.value, '1234.56', 'receipt.total');
        assertEqual(receipt.currency?.value, 'EUR', 'receipt.currency');
        assertEqual(receipt.date?.value, '2026-11-22', 'receipt.date');
        assertEqual(receipt.time?.value, '08:15', 'receipt.time');
      });
    },
  },
  {
    name: 'pdf: one result per page with page indices',
    run: async () => {
      const results = await processDocuments({
        images: [fixtureUri('invoicePdf')],
      });
      assertEqual(results.length, 2, 'page count');
      results.forEach((r, i) => {
        assertFileDetails(r, 'image/jpeg', 'jpg');
        assertEqual(r.sourceIndex, 0, `page ${i} sourceIndex`);
        assertEqual(r.pageIndex, i, `page ${i} pageIndex`);
        assertNear(r.width, A4_PAGE_WIDTH, `page ${i} width`);
        assertNear(r.height, A4_PAGE_HEIGHT, `page ${i} height`);
      });
      assertContains(results[0]!.text, 'INV-2026-0042', 'page 1 text');
      assertContains(results[0]!.text, 'Toner', 'page 1 text');
      assertContains(results[1]!.text, 'PAGE TWO SUMMARY', 'page 2 text');
      assertContains(results[1]!.text, '282,80', 'page 2 text');
      assertEqual(
        parseReceipt(results[1]!).total?.value,
        '282.80',
        'page 2 receipt.total'
      );
    },
  },
  {
    name: 'pdf: maxPageCount limits rendered pages',
    run: async () => {
      const results = await processDocuments({
        images: [fixtureUri('invoicePdf')],
        maxPageCount: 1,
        includeText: false,
      });
      assertEqual(results.length, 1, 'page count');
    },
  },
  {
    name: 'pdf: maxPageCount 0 renders every page',
    run: async () => {
      const results = await processDocuments({
        images: [fixtureUri('invoicePdf')],
        maxPageCount: 0,
        includeText: false,
      });
      assertEqual(results.length, 2, 'page count');
    },
  },
  {
    name: 'batch: mixed PDF + image keeps input order',
    run: async () => {
      const results = await processDocuments({
        images: [fixtureUri('invoicePdf'), fixtureUri('receiptUs')],
        includeText: false,
      });
      assertEqual(
        JSON.stringify(results.map((r) => [r.sourceIndex, r.pageIndex])),
        JSON.stringify([
          [0, 0],
          [0, 1],
          [1, 0],
        ]),
        'source/page indices'
      );
    },
  },
  {
    name: 'source: data URI',
    run: async () => {
      const r = single(await processDocuments({ images: [TINY_PNG_DATA_URI] }));
      assertContains(r.text, 'DATA URI OK', 'text');
    },
  },
  {
    name: 'source: raw base64 JPEG (starts with "/9j/", not a path)',
    run: async () => {
      const r = single(await processDocuments({ images: [TINY_JPEG_BASE64] }));
      // The bytes decoded as the 700×200 fixture image (not treated as a path)…
      assertEqual(r.width, 700, 'width');
      assertEqual(r.height, 200, 'height');
      assertEqual(r.mimeType, 'image/jpeg', 'mimeType');
      // …and were read. Only the unambiguous words: small JPEGs can read "OK" as "0K".
      assertContains(r.text, 'RAW BASE64', 'text');
    },
  },
  {
    name: 'source: PDF data URI',
    run: async () => {
      const r = single(await processDocuments({ images: [TINY_PDF_DATA_URI] }));
      assertEqual(r.pageIndex, 0, 'pageIndex');
      assertContains(r.text, 'PDF DATA OK', 'text');
    },
  },
  {
    name: 'source: output file:// URI can be processed again',
    run: async () => {
      const first = single(
        await processDocuments({
          images: [fixtureUri('receiptUs')],
          includeText: false,
        })
      );
      assert(first.uri, 'first pass should produce an output uri');
      const r = single(await processDocuments({ images: [first.uri!] }));
      assertContains(r.text, 'GREENLEAF MARKET', 'text');
    },
  },
  {
    name: 'options: includeText false skips OCR',
    run: async () => {
      const r = single(
        await processDocuments({
          images: [fixtureUri('receiptUs')],
          includeText: false,
        })
      );
      assertEqual(r.text, undefined, 'text');
      assertEqual(r.blocks, undefined, 'blocks');
      assertEqual(r.metadata?.ocrEngine, OcrEngine.NONE, 'metadata.ocrEngine');
    },
  },
  {
    name: 'options: textVersion 1 (raw engine) with confidence',
    run: async () => {
      const r = single(
        await processDocuments({
          images: [fixtureUri('receiptUs')],
          textVersion: 1,
        })
      );
      assertEqual(
        r.metadata?.ocrEngine,
        expectedV1Engine,
        'metadata.ocrEngine'
      );
      assertEqual(r.metadata?.textVersion, 1, 'metadata.textVersion');
      assertBlocks(r, true);
      assertUsReceipt(r);
    },
  },
  {
    name: 'options: ocrOptimized filter changes the image and keeps it readable',
    run: async () => {
      const withFilter = (filter: FilterType) =>
        processDocuments({
          images: [fixtureUri('receiptUs')],
          filter,
          format: Format.PNG,
          includeBase64: true,
        }).then(single);
      const original = await withFilter(Filter.COLOR);
      const filtered = await withFilter(Filter.OCR_OPTIMIZED);
      assertEqual(
        filtered.metadata?.filter,
        Filter.OCR_OPTIMIZED,
        'metadata.filter'
      );
      assert(
        original.base64 !== filtered.base64,
        'filtered output should differ from the unfiltered image'
      );
      assertContains(filtered.text, 'TOTAL', 'filtered text');
    },
  },
  {
    name: 'options: includeBase64 returns the encoded file',
    run: async () => {
      const r = single(
        await processDocuments({
          images: [fixtureUri('receiptUs')],
          includeBase64: true,
          includeText: false,
        })
      );
      assert(r.base64?.startsWith('/9j/'), 'base64 should be a JPEG');
      assert(r.base64!.length > 1000, 'base64 should not be empty');
    },
  },
  {
    name: 'options: recognitionLanguages + customWords are accepted (iOS)',
    skip: onlyIOS,
    run: async () => {
      const r = single(
        await processDocuments({
          images: [fixtureUri('receiptDe')],
          recognitionLanguages: ['de-DE', 'en-US'],
          customWords: ['SONNENSCHEIN'],
        })
      );
      assertContains(r.text, 'SONNENSCHEIN', 'text');
      assertEqual(parseReceipt(r).total?.value, '1234.56', 'receipt.total');
    },
  },
  {
    name: 'structure: detected money, and barcodes on devices (iOS 26+)',
    skip: onlyIOS26,
    run: async (ctx) => {
      const r = single(
        await processDocuments({
          images: [fixtureUri('receiptQr')],
          includeStructure: true,
        })
      );
      const structure = r.structure;
      assert(structure, 'structure should be present');
      const money = structure!.detectedData.filter(
        (d) => d.type === DetectedDataType.MONEY
      );
      assert(
        money.some((m) => m.value === '7.30' && m.currency === 'GBP'),
        `expected £7.30 money match, got ${JSON.stringify(money)}`
      );
      // Vision's barcode detector does not run in the iOS Simulator (the same
      // request finds this QR code on macOS and on devices), so only assert it on devices.
      if (!ctx.simulator) {
        const qr = structure!.barcodes.find(
          (b) => b.payload === 'RCPT-2026-11-22-0042'
        );
        assert(
          qr,
          `QR payload not found in ${JSON.stringify(structure!.barcodes)}`
        );
        assertEqual(qr!.symbology, 'qr', 'barcode symbology');
      }
    },
  },
  {
    name: 'structure: table cells from the PDF invoice (iOS 26+)',
    skip: onlyIOS26,
    run: async () => {
      const [page1] = await processDocuments({
        images: [fixtureUri('invoicePdf')],
        maxPageCount: 1,
        includeStructure: true,
      });
      const tables = page1!.structure?.tables ?? [];
      assert(tables.length >= 1, 'expected at least one table');
      const table = tables[0]!;
      assertEqual(table.rowCount, 4, 'table.rowCount');
      assertEqual(table.columnCount, 3, 'table.columnCount');
      const toner = table.cells.find((c) => c.text.trim() === 'Toner');
      assert(
        toner,
        `"Toner" cell not found in ${JSON.stringify(table.cells.map((c) => c.text))}`
      );
      const amount = table.cells.find(
        (c) => c.row === toner!.row && c.column === 2
      );
      assertEqual(amount?.text.trim(), '180,50', 'Toner amount cell');
    },
  },
  {
    name: 'structure: absent when the platform cannot provide it',
    skip: () =>
      hasDocumentRequest ? 'platform provides structure' : undefined,
    run: async () => {
      const r = single(
        await processDocuments({
          images: [fixtureUri('receiptQr')],
          includeStructure: true,
        })
      );
      assertEqual(r.structure, undefined, 'structure');
    },
  },
  {
    name: 'concurrency: parallel processDocuments calls each resolve',
    run: async () => {
      const [a, b] = await Promise.all([
        processDocuments({ images: [fixtureUri('receiptUs')] }),
        processDocuments({ images: [fixtureUri('receiptDe')] }),
      ]);
      assertContains(a[0]?.text, 'GREENLEAF', 'first call');
      assertContains(b[0]?.text, 'SONNENSCHEIN', 'second call');
    },
  },
  {
    name: 'errors: missing file → INVALID_SOURCE naming the index',
    run: async () => {
      await assertRejects(
        processDocuments({
          images: [
            fixtureUri('receiptUs'),
            'file:///does/not/exist/receipt.jpg',
          ],
        }),
        ScannerErrorCode.INVALID_SOURCE,
        'index 1'
      );
    },
  },
  {
    name: 'errors: data that is not an image or PDF → INVALID_SOURCE',
    run: async () => {
      await assertRejects(
        processDocuments({
          images: ['data:text/plain;base64,aGVsbG8gd29ybGQ='],
        }),
        ScannerErrorCode.INVALID_SOURCE
      );
    },
  },
  {
    name: 'errors: remote URL is refused (no network access)',
    run: async () => {
      await assertRejects(
        processDocuments({ images: ['https://example.com/receipt.jpg'] }),
        ScannerErrorCode.INVALID_SOURCE,
        LOCAL_ONLY_MESSAGE
      );
    },
  },
  {
    name: 'errors: iOS ph:// identifiers → INVALID_SOURCE',
    skip: onlyIOS,
    run: async () => {
      await assertRejects(
        processDocuments({
          images: ['ph://ED7AC36B-A150-4C38-BB8C-B6D696F4F2ED/L0/001'],
        }),
        ScannerErrorCode.INVALID_SOURCE,
        'ph://'
      );
    },
  },
  {
    name: 'errors: data URI that is not base64 → INVALID_SOURCE',
    run: async () => {
      await assertRejects(
        processDocuments({ images: ['data:image/png,not-base64-data'] }),
        ScannerErrorCode.INVALID_SOURCE
      );
    },
  },
  {
    name: 'errors: options without images → CONFIGURATION_ERROR',
    run: async () => {
      await assertRejects(
        // Deliberately invalid: JS callers without types can send this.
        processDocuments({} as Parameters<typeof processDocuments>[0]),
        ScannerErrorCode.CONFIGURATION_ERROR
      );
    },
  },
  {
    name: 'errors: empty images → CONFIGURATION_ERROR',
    run: async () => {
      await assertRejects(
        processDocuments({ images: [] }),
        ScannerErrorCode.CONFIGURATION_ERROR
      );
    },
  },
  {
    name: 'scan: scanDocuments() without options is safe; a second scan is refused',
    // The scanner UI stays open afterwards (on simulators where VisionKit's camera
    // is supported), so the runner schedules this after every other test, and it
    // only runs automated: from the button it would cover the results.
    terminal: true,
    skip: (ctx) => {
      if (!isIOS || !ctx.simulator) {
        return 'needs the iOS Simulator (the camera UI cannot be automated)';
      }
      return ctx.automated
        ? undefined
        : 'runs only from the CI launcher (it leaves the camera scanner open)';
    },
    run: async () => {
      // No options: used to crash iOS (null C++ reference from Codegen).
      const first = scanDocuments().then(
        () => 'resolved' as const,
        (e: unknown) => e
      );
      const second = await scanDocuments().then(
        () => 'resolved' as const,
        (e: unknown) => e
      );
      let timer: ReturnType<typeof setTimeout> | undefined;
      const firstSettled = await Promise.race([
        first,
        new Promise<'open'>((resolve) => {
          timer = setTimeout(() => resolve('open'), SCANNER_OPEN_GRACE_MS);
        }),
      ]);
      clearTimeout(timer);

      if (firstSettled === 'open') {
        // The scanner UI is showing: the concurrent call must be refused.
        assert(
          isScannerError(second, ScannerErrorCode.OPERATION_FAILED),
          `second scan: expected OPERATION_FAILED, got ${JSON.stringify(second)}`
        );
      } else {
        // No document camera on this runtime: both calls report it.
        assert(
          isScannerError(firstSettled, ScannerErrorCode.NOT_SUPPORTED) &&
            isScannerError(second, ScannerErrorCode.NOT_SUPPORTED),
          `expected NOT_SUPPORTED, got ${JSON.stringify([firstSettled, second])}`
        );
      }
      assert(
        !isCancelError(second),
        'a refused scan must not look like a cancel'
      );
    },
  },
];
