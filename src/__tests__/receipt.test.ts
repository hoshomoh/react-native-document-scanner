import { readFileSync } from 'fs';
import { join } from 'path';

import { DateOrder, parseReceipt, type ParsedReceipt } from '../receipt';
import type { ScanMetadata, TextBlock } from '../NativeDocumentScanner';

const FIXTURES = join(__dirname, '..', '__fixtures__');

function readReceipt(name: string): string {
  return readFileSync(join(FIXTURES, 'receipts', name), 'utf-8');
}

interface Expected {
  total?: string;
  currency?: string;
  merchant?: string;
  date?: string;
  time?: string;
}

/** Compares only the values; `undefined` means the field must be absent. */
function values(r: ParsedReceipt): Expected {
  return {
    total: r.total?.value,
    currency: r.currency?.value,
    merchant: r.merchant?.value,
    date: r.date?.value,
    time: r.time?.value,
  };
}

function expectValues(r: ParsedReceipt, expected: Expected) {
  expect(values(r)).toEqual({
    total: expected.total,
    currency: expected.currency,
    merchant: expected.merchant,
    date: expected.date,
    time: expected.time,
  });
}

// ─── Plain-text fixtures (text in → fields out) ──────────────────────────────

const TEXT_CASES: Array<[string, Expected]> = [
  [
    'en-us-grocery.txt',
    {
      total: '13.29',
      currency: 'USD',
      merchant: 'SUNNY DAYS MARKET',
      // 03/04/2026 is ambiguous; USD → read as month/day/year.
      date: '2026-03-04',
      time: '18:41',
    },
  ],
  [
    'en-gb-cafe.txt',
    {
      total: '17.16',
      currency: 'GBP',
      merchant: 'The Copper Kettle Cafe',
      date: '2026-11-22',
      time: '13:05',
    },
  ],
  [
    'de-supermarkt.txt',
    {
      total: '1218.92',
      currency: 'EUR',
      merchant: 'FRISCHMARKT HOFMANN',
      date: '2026-11-22',
      time: '14:32',
    },
  ],
  [
    'de-baeckerei.txt',
    {
      total: '7.51',
      currency: 'EUR',
      merchant: 'Bäckerei Sonnenschein GmbH',
      date: '2026-11-22',
      time: '07:45',
    },
  ],
  [
    'fr-brasserie.txt',
    {
      total: '56.30',
      currency: 'EUR',
      merchant: 'BRASSERIE DU PORT',
      date: '2026-11-22',
      time: '20:15',
    },
  ],
  [
    'fr-hypermarche.txt',
    {
      total: '1088.90',
      currency: 'EUR',
      merchant: 'HYPERMARCHÉ LES TILLEULS',
      // 05/03/2026 is ambiguous; EUR → day/month/year.
      date: '2026-03-05',
      time: '09:12',
    },
  ],
  [
    'es-supermercado.txt',
    {
      total: '24.84',
      currency: 'EUR',
      merchant: 'SUPERMERCADOS LA HUERTA S.L.',
      date: '2026-11-22',
      time: '19:47',
    },
  ],
  [
    'es-ferreteria.txt',
    {
      total: '1234.56',
      currency: 'EUR',
      merchant: 'FERRETERÍA EL CLAVO',
      date: '2026-11-22',
      time: undefined,
    },
  ],
  [
    'tr-market.txt',
    {
      total: '1297.40',
      currency: 'TRY',
      merchant: 'YILDIZ GIDA MARKET',
      date: '2026-11-22',
      time: '18:20',
    },
  ],
  [
    'tr-kafe.txt',
    {
      total: '245.00',
      currency: 'TRY',
      merchant: 'KAHVE DURAĞI',
      date: '2026-11-22',
      time: '10:05',
    },
  ],
  [
    'ng-superstore.txt',
    {
      total: '38108.75',
      currency: 'NGN',
      merchant: 'MAMA CHI SUPERSTORE',
      date: '2026-11-22',
      time: '15:10',
    },
  ],
  [
    'ng-pharmacy.txt',
    {
      total: '7350.00',
      currency: 'NGN',
      merchant: 'GOODHEALTH PHARMACY',
      date: '2026-11-22',
      time: '09:30',
    },
  ],
  [
    'en-next-line.txt',
    {
      total: '16.73',
      currency: undefined,
      merchant: 'Corner Books',
      date: '2026-11-22',
      time: '16:05',
    },
  ],
  [
    'en-no-keyword.txt',
    {
      total: '16.45',
      currency: undefined,
      merchant: 'Farmers Stall 7',
      date: undefined,
      time: undefined,
    },
  ],
];

describe('parseReceipt · plain-text fixtures', () => {
  test.each(TEXT_CASES)('%s', (file, expected) => {
    expectValues(parseReceipt(readReceipt(file)), expected);
  });

  it('gives every field a confidence in [0, 1] and at least one source', () => {
    for (const [file] of TEXT_CASES) {
      const r = parseReceipt(readReceipt(file));
      for (const field of Object.values(r)) {
        expect(field.confidence).toBeGreaterThanOrEqual(0);
        expect(field.confidence).toBeLessThanOrEqual(1);
        expect(field.sources.length).toBeGreaterThan(0);
        for (const s of field.sources) {
          expect(s.blockIndices).toEqual([]);
        }
      }
    }
  });

  it('chooses the total over subtotal, tax and change lines', () => {
    const r = parseReceipt(readReceipt('en-us-grocery.txt'));
    expect(r.total?.sources[0]?.text).toBe('TOTAL $13.29');
  });

  it('reads the amount from the next line when the label stands alone', () => {
    const r = parseReceipt(readReceipt('en-next-line.txt'));
    expect(r.total?.sources.map((s) => s.text)).toEqual(['TOTAL', '16.73']);
  });

  it('is less confident when it falls back to the largest amount', () => {
    const fallback = parseReceipt(readReceipt('en-no-keyword.txt'));
    const labelled = parseReceipt(readReceipt('en-us-grocery.txt'));
    expect(fallback.total!.confidence).toBeLessThan(0.5);
    expect(labelled.total!.confidence).toBeGreaterThan(0.8);
  });
});

// ─── Focused cases ───────────────────────────────────────────────────────────

describe('parseReceipt · amounts', () => {
  test.each([
    ['TOTAL 46,20', '46.20'],
    ['TOTAL 46.20', '46.20'],
    ['SUMME 1.234,56', '1234.56'],
    ['TOTAL 1,234.56', '1234.56'],
    ['TOTAL À PAYER 1 234,56 €', '1234.56'],
    ["TOTAL CHF 1'234.50", '1234.50'],
    ['TOTAL EUR 12,00', '12.00'],
    ['TOTAL 12.00 €', '12.00'],
    ['TOPLAM ₺1.234,56', '1234.56'],
    ['TOPLAM 1.234,56 TL', '1234.56'],
    ['Total 0012,50', '12.50'],
    ['TOTAL ¥1,200', '1200'],
    ['TOTAL 71, 00', '71.00'],
  ])('%s → %s', (text, total) => {
    expect(parseReceipt(text).total?.value).toBe(total);
  });

  it('ignores integers without a currency next to them', () => {
    expect(parseReceipt('TOTAL 3 ITEMS\nTOTAL 1200').total).toBeUndefined();
  });

  it('never takes a discount line as the total', () => {
    expect(parseReceipt('RABATT -5,00\nSUMME 10,00').total?.value).toBe(
      '10.00'
    );
    expect(parseReceipt('Pfand 0,25-\nSUMME 4,75').total?.value).toBe('4.75');
  });

  it('does not read percentages or dates as amounts', () => {
    const r = parseReceipt('Datum 22.11.2026\nMwSt 19,00%\nSUMME 9,99');
    expect(r.total?.value).toBe('9.99');
  });

  test.each([
    ['ZWISCHENSUMME 10,00\nGESAMT 12,00', '12.00'],
    ['SOUS-TOTAL 10,00\nTOTAL TTC 12,00', '12.00'],
    ['ARA TOPLAM 10,00\nTOPLAM KDV 1,00\nTOPLAM 12,00', '12.00'],
    ['TOTAL 12.00\nTIP 2.00\nTOTAL TAX 0.50', '12.00'],
    ['Gesamt inkl. MwSt 12,00\nMwSt 19% 1,92', '12.00'],
    ['TOTAL (IVA incluido) 12,00\nIVA 21% 2,08', '12.00'],
    ['TOTAL HT 10,00\nTVA 20% 2,00\nNET À PAYER 12,00', '12.00'],
    ['IMPORTE 12,00\nENTREGADO 20,00\nCAMBIO 8,00', '12.00'],
    ['TOTAL 12.00\nCASH TENDERED 20.00\nCHANGE DUE 8.00', '12.00'],
  ])('picks the real total: %j', (text, total) => {
    expect(parseReceipt(text).total?.value).toBe(total);
  });
});

describe('parseReceipt · currency', () => {
  test.each([
    ['TOTAL €5,00', 'EUR'],
    ['TOTAL £5.00', 'GBP'],
    ['TOTAL $5.00', 'USD'],
    ['TOTAL US$5.00', 'USD'],
    ['TOTAL CA$5.00', 'CAD'],
    ['TOTAL C$5.00', 'CAD'],
    ['TOTAL A$5.00', 'AUD'],
    ['TOTAL ₦5,000.00', 'NGN'],
    ['TOTAL NGN 5,000.00', 'NGN'],
    ['TOTAL N5,000.00', 'NGN'],
    ['TOPLAM ₺5,00', 'TRY'],
    ['TOPLAM 5,00 TL', 'TRY'],
    ['TOTAL CHF 5.00', 'CHF'],
    ['TOTAL Fr. 5.00', 'CHF'],
    ['TOTAL ¥500', 'JPY'],
    ['TOTAL ₹500.00', 'INR'],
  ])('%s → %s', (text, currency) => {
    expect(parseReceipt(text).currency?.value).toBe(currency);
  });

  it('is undefined when no currency is printed', () => {
    expect(parseReceipt('TOTAL 5.00').currency).toBeUndefined();
  });

  it('does not treat words that look like codes as currencies', () => {
    const r = parseReceipt('Atatürk Cad. No:15\nPlease try again\nTOTAL 5,00');
    expect(r.currency).toBeUndefined();
  });
});

describe('parseReceipt · dates and times', () => {
  test.each([
    ['22.11.2026', '2026-11-22'],
    ['22/11/2026', '2026-11-22'],
    ['22-11-2026', '2026-11-22'],
    ['2026-11-22', '2026-11-22'],
    ['22.11.26', '2026-11-22'],
    ['28. 12. 2025', '2025-12-28'],
    ['11/22/2026', '2026-11-22'],
    ['22 Nov 2026', '2026-11-22'],
    ['Nov 22, 2026', '2026-11-22'],
    ['November 22nd 2026', '2026-11-22'],
    ['22. November 2026', '2026-11-22'],
    ['22. März 2026', '2026-03-22'],
    ['22 nov. 2026', '2026-11-22'],
    ['22 de noviembre de 2026', '2026-11-22'],
    ['22 Kasım 2026', '2026-11-22'],
    ['22 Şubat 2026', '2026-02-22'],
  ])('%s → %s', (text, date) => {
    expect(parseReceipt(text).date?.value).toBe(date);
  });

  it('re-joins a year split by OCR (ML Kit on a re-encoded photo)', () => {
    const r = parseReceipt('Date:      11/22/2 026          Time:    14:32');
    expect(r.date?.value).toBe('2026-11-22');
    expect(r.time?.value).toBe('14:32');
  });

  it('does not join a short year with a following time or amount', () => {
    const r = parseReceipt('22.11.26 08:15\nSUMME EUR 12,40');
    expect(r.date?.value).toBe('2026-11-22');
    expect(r.time?.value).toBe('08:15');
    expect(r.total?.value).toBe('12.40');
  });

  it('rejects impossible calendar dates', () => {
    expect(parseReceipt('31.02.2026').date).toBeUndefined();
    expect(parseReceipt('29.02.2025').date).toBeUndefined();
    expect(parseReceipt('29.02.2028').date?.value).toBe('2028-02-29');
  });

  it('honours dateOrder for ambiguous dates', () => {
    expect(parseReceipt('03/04/2026').date?.value).toBe('2026-04-03');
    expect(
      parseReceipt('03/04/2026', { dateOrder: DateOrder.MDY }).date?.value
    ).toBe('2026-03-04');
    expect(
      parseReceipt('26/11/22', { dateOrder: DateOrder.YMD }).date?.value
    ).toBe('2026-11-22');
  });

  it('prefers the labelled purchase date over a return-by date', () => {
    const r = parseReceipt(
      'Rückgabe bis zum 30.01.2026 möglich\nDatum: 10.12.2025'
    );
    expect(r.date?.value).toBe('2025-12-10');
  });

  test.each([
    ['14:32', '14:32'],
    ['14:32:05', '14:32'],
    ['2:32 PM', '14:32'],
    ['12:05 AM', '00:05'],
    ['14.32 Uhr', '14:32'],
    ['20h15', '20:15'],
  ])('%s → %s', (text, time) => {
    expect(parseReceipt(text).time?.value).toBe(time);
  });

  it('does not read prices as times', () => {
    expect(parseReceipt('TOTAL 14.32').time).toBeUndefined();
  });
});

describe('parseReceipt · merchant', () => {
  it('trims store numbers and decoration', () => {
    expect(
      parseReceipt('*** CORNER SHOP #1234 ***\nTOTAL 1.00').merchant?.value
    ).toBe('CORNER SHOP');
    expect(
      parseReceipt('Fresh Foods Store 0042\nTOTAL 1.00').merchant?.value
    ).toBe('Fresh Foods');
  });

  it('skips receipt furniture, addresses and contact lines', () => {
    const r = parseReceipt(
      'Willkommen\nKassenbon\nTel. 030 123456\nwww.example.de\nKiezladen Müller\nHauptstr. 1'
    );
    expect(r.merchant?.value).toBe('Kiezladen Müller');
  });
});

describe('parseReceipt · edge cases', () => {
  it('returns an empty object for empty input', () => {
    expect(parseReceipt('')).toEqual({});
    expect(parseReceipt({})).toEqual({});
    expect(parseReceipt({ text: '', blocks: [] })).toEqual({});
  });

  it('falls back to text when blocks are empty', () => {
    expect(parseReceipt({ text: 'TOTAL 5.00', blocks: [] }).total?.value).toBe(
      '5.00'
    );
  });
});

// ─── Regression tests from code review ───────────────────────────────────────
// Expected values are read off each input by hand.

describe('parseReceipt · refunds (negative totals)', () => {
  test.each([
    ['TOTAL -$12.00', '-12.00'],
    ['TOTAL $-12.00', '-12.00'],
    ['TOTAL -12.00', '-12.00'],
    ['TOTAL − 12.00', '-12.00'],
    ['TOTAL (12.00)', '-12.00'],
    ['TOTAL 12.00CR', '-12.00'],
    ['TOTAL 12,00-', '-12.00'],
    ['Item 5,00\nTOTAL -5,00', '-5.00'],
  ])('%j → %s', (text, total) => {
    expect(parseReceipt(text).total?.value).toBe(total);
  });

  test.each([
    // A dash before a payment method is punctuation, not a sign.
    ['Total 5.00 - Visa', '5.00'],
    // A minus between two amounts is arithmetic; the first amount is the total.
    ['TOTAL 12,00 - 2,00', '12.00'],
    ['TOTAL 3 x 4.00 12.00', '12.00'],
  ])('%j → %s', (text, total) => {
    expect(parseReceipt(text).total?.value).toBe(total);
  });
});

describe('parseReceipt · labels and tax', () => {
  test.each([
    ['Subtotal 10.00\nTax 1.00\nTotal after tax 11.00', '11.00'],
    ['Item 3.00\nTotal w/ Tax 3.27', '3.27'],
    ['Total TVA incluse 12,00', '12.00'],
    ['Total MwSt. enthalten 12,00', '12.00'],
  ])('tax-included total %j → %s', (text, total) => {
    expect(parseReceipt(text).total?.value).toBe(total);
  });

  test.each([
    ['Total: 12.00 Tip: 2.00', '12.00'],
    ['Tip: 2.00 Total: 14.00', '14.00'],
  ])('two labels on one line %j → %s', (text, total) => {
    expect(parseReceipt(text).total?.value).toBe(total);
  });

  it('pairs a dual-currency total with its own currency', () => {
    const a = parseReceipt('SHOP\nTOTAL 23.47 EUR / 45.90 BGN');
    expect([a.total?.value, a.currency?.value]).toEqual(['23.47', 'EUR']);
    const b = parseReceipt('Total EUR 10.00 (BGN 19.56)');
    expect([b.total?.value, b.currency?.value]).toEqual(['10.00', 'EUR']);
  });

  test.each([
    ['TOTAL 1200 EUR', '1200', 'EUR'],
    ['TOTAL 1200 USD', '1200', 'USD'],
    ['TOTAL EUR 1200', '1200', 'EUR'],
  ])('integer amount with an ISO code %j', (text, total, currency) => {
    const r = parseReceipt(text);
    expect([r.total?.value, r.currency?.value]).toEqual([total, currency]);
  });

  test.each(['TOTAL 1.23,45', 'TOTAL 12.00.50', 'Bon-Nr 22.11.2026.1'])(
    'malformed numbers are not amounts: %j',
    (text) => {
      expect(parseReceipt(text).total).toBeUndefined();
    }
  );

  it('is as confident with a currency on the next line as without', () => {
    const withCurrency = parseReceipt('TOTAL\n12,00 EUR').total!;
    const without = parseReceipt('TOTAL\n12,00').total!;
    expect(withCurrency.value).toBe('12.00');
    expect(withCurrency.confidence).toBe(without.confidence);
  });
});

describe('parseReceipt · currency evidence', () => {
  it('does not read a French VAT id (FR 32…) as Swiss francs', () => {
    expect(
      parseReceipt(
        'BRASSERIE\nN° TVA intracom. FR 32 123456789\nTOTAL TTC 12,00'
      ).currency
    ).toBeUndefined();
    expect(
      parseReceipt('TVA FR32123456789\nTOTAL 12,00').currency
    ).toBeUndefined();
  });

  it('reports a bare $ as USD with lower confidence than an explicit code', () => {
    const bare = parseReceipt('TOTAL $12.00').currency!;
    const explicit = parseReceipt('TOTAL USD 12.00').currency!;
    expect(bare.value).toBe('USD');
    expect(bare.confidence).toBeLessThan(explicit.confidence);
  });

  it('does not read dates month-first from a bare $ alone', () => {
    // Australian receipt: 3 April.
    const r = parseReceipt('WOOLWORTHS\n03/04/2026 10:15\nTOTAL $12.00');
    expect(r.date?.value).toBe('2026-04-03');
  });

  it('reads dates month-first for USD named explicitly or with a US address', () => {
    expect(parseReceipt('03/04/2026\nTOTAL USD 12.00').date?.value).toBe(
      '2026-03-04'
    );
    expect(
      parseReceipt('SHOP\nAustin, TX 78701\n03/04/2026\nTOTAL $12.00').date
        ?.value
    ).toBe('2026-03-04');
  });
});

describe('parseReceipt · dates and times (review)', () => {
  it('ignores a French return-by date even though "le" precedes it', () => {
    const r = parseReceipt(
      'LE CLUB\nTOTAL 5,00\n22.11.2026\nRetour avant le 22.12.2026'
    );
    expect(r.date?.value).toBe('2026-11-22');
  });

  it('treats "le" directly before a date as a date label', () => {
    expect(parseReceipt('Le 22/11/2026 à 14:32\nTOTAL 5,00').date?.value).toBe(
      '2026-11-22'
    );
  });

  test.each([
    ['TARİH 22.11.2026\nSAAT 18.20\nTOPLAM 50,00 TL', '18:20', '50.00'],
    ['Uhrzeit 20.15', '20:15', undefined],
    ['Zeit: 14.32', '14:32', undefined],
    ['TOTAL 10.45 Uhr', '10:45', undefined],
  ])('labelled dotted time %j', (text, time, total) => {
    const r = parseReceipt(text);
    expect(r.time?.value).toBe(time);
    expect(r.total?.value).toBe(total);
  });

  test.each([
    ['22nd Nov 2026', '2026-11-22'],
    ['22.11.99', '1999-11-22'],
    ['22.11.26', '2026-11-22'],
  ])('%j → %s', (text, date) => {
    expect(parseReceipt(text).date?.value).toBe(date);
  });

  test.each(['Time 0:30 PM', 'Seat 1H30'])('no time in %j', (text) => {
    expect(parseReceipt(text).time).toBeUndefined();
  });
});

describe('parseReceipt · merchant (review)', () => {
  test.each([
    ['Total items: 3\nTOTAL 9.99'],
    ['TOTAL\n12,00'],
    ['Total 12.00\nEUR'],
    ['TOTAL 10.45 Uhr'],
  ])('a label line is never the merchant: %j', (text) => {
    expect(parseReceipt(text).merchant).toBeUndefined();
  });

  test.each([
    ['TOTAL WINE & MORE\nTOTAL 5.00', 'TOTAL WINE & MORE'],
    ['THE SPORTS BAR\nTOTAL 5.00', 'THE SPORTS BAR'],
  ])('keeps shop names that contain a label word: %j', (text, merchant) => {
    expect(parseReceipt(text).merchant?.value).toBe(merchant);
  });

  it('finds the merchant on a receipt that starts low in the photo', () => {
    const rows = ['ACME STORES', 'Milk  2.00', 'TOTAL  2.00'];
    const blocks: TextBlock[] = rows.map((text, i) => ({
      text,
      frame: { x: 0.2, y: 0.35 + i * 0.05, width: 0.5, height: 0.03 },
    }));
    expect(parseReceipt({ blocks }).merchant?.value).toBe('ACME STORES');
  });
});

describe('parseReceipt · text normalisation', () => {
  it('keeps positions aligned for characters whose upper case is longer', () => {
    // ŉ upper-cases to two characters; the time mask must not shift onto the price.
    const r = parseReceipt('TOTAL ŉŉ 10:00 5,00');
    expect(r.total?.value).toBe('5.00');
    expect(r.time?.value).toBe('10:00');
  });

  it('keeps positions aligned for Hangul', () => {
    const r = parseReceipt('합계합계 12:30 5,00');
    expect(r.total?.value).toBe('5.00');
    expect(r.time?.value).toBe('12:30');
  });
});

describe('parseReceipt · performance', () => {
  test.each([
    ['a line of 20,000 digits', '9'.repeat(20_000)],
    ['a line of 10,000 "1 "', '1 '.repeat(10_000)],
    ['a line of 5,000 "11/"', '11/'.repeat(5_000)],
    ['5,000 receipt lines', 'Item 1,00\n'.repeat(5_000) + 'TOTAL 5000,00'],
  ])('parses %s in under 200 ms', (_name, text) => {
    const started = Date.now();
    parseReceipt(text);
    expect(Date.now() - started).toBeLessThan(200);
  });
});

// ─── Blocks input ────────────────────────────────────────────────────────────

/**
 * Lays a plain-text receipt out as OCR blocks: each line becomes a label
 * block on the left and an amount block on the right (when the line ends in
 * an amount), shuffled so the parser has to rebuild the rows from geometry.
 */
function toBlocks(text: string): TextBlock[] {
  const blocks: TextBlock[] = [];
  const lineHeight = 0.02;
  text
    .split('\n')
    .filter((l) => l.trim())
    .forEach((line, i) => {
      const y = 0.05 + i * 0.03;
      const m = line.match(/^(.*?)\s{2,}(\S.*)$/);
      if (m) {
        blocks.push({
          text: m[1]!.trim(),
          frame: { x: 0.05, y, width: 0.45, height: lineHeight },
          confidence: 0.9,
        });
        blocks.push({
          text: m[2]!.trim(),
          // Slightly lower, as on a skewed photo.
          frame: { x: 0.65, y: y + 0.004, width: 0.3, height: lineHeight },
          confidence: 0.9,
        });
      } else {
        blocks.push({
          text: line.trim(),
          frame: { x: 0.05, y, width: 0.6, height: lineHeight },
          confidence: 0.9,
        });
      }
    });
  // Deterministic shuffle (reverse + interleave) — order must not matter.
  const reversed = [...blocks].reverse();
  return reversed
    .filter((_, i) => i % 2 === 0)
    .concat(reversed.filter((_, i) => i % 2 === 1));
}

const METADATA: ScanMetadata = {
  platform: 'android',
  textVersion: 1,
  filter: 'color',
  ocrEngine: 'MLKit',
} as ScanMetadata;

describe('parseReceipt · blocks input', () => {
  test.each(TEXT_CASES.filter(([f]) => f !== 'en-no-keyword.txt'))(
    'blocks and plain text agree: %s',
    (file) => {
      const text = readReceipt(file);
      const fromText = values(parseReceipt(text));
      const fromBlocks = values(
        parseReceipt({ blocks: toBlocks(text), metadata: METADATA })
      );
      expect(fromBlocks).toEqual(fromText);
    }
  );

  it('reports the blocks each field came from', () => {
    const blocks: TextBlock[] = [
      {
        text: 'Total',
        frame: { x: 0.1, y: 0.6, width: 0.2, height: 0.02 },
        confidence: 0.95,
      },
      {
        text: 'ACME STORES',
        frame: { x: 0.3, y: 0.02, width: 0.4, height: 0.05 },
        confidence: 0.9,
      },
      {
        text: '22.11.2026 14:32',
        frame: { x: 0.1, y: 0.1, width: 0.5, height: 0.02 },
        confidence: 0.8,
      },
      {
        text: '€ 46,20',
        frame: { x: 0.7, y: 0.603, width: 0.2, height: 0.02 },
        confidence: 0.85,
      },
      {
        text: 'Milk',
        frame: { x: 0.1, y: 0.3, width: 0.2, height: 0.02 },
        confidence: 0.9,
      },
      {
        text: '46,20',
        frame: { x: 0.7, y: 0.3, width: 0.2, height: 0.02 },
        confidence: 0.9,
      },
    ];
    const r = parseReceipt({ blocks, metadata: METADATA });

    expect(r.total?.value).toBe('46.20');
    expect(r.total?.sources).toEqual([
      { text: 'Total € 46,20', lineIndex: 3, blockIndices: [0, 3] },
    ]);
    expect(r.currency?.value).toBe('EUR');
    expect(r.currency?.sources[0]?.blockIndices).toEqual([0, 3]);
    expect(r.merchant?.value).toBe('ACME STORES');
    expect(r.merchant?.sources[0]?.blockIndices).toEqual([1]);
    expect(r.date?.value).toBe('2026-11-22');
    expect(r.date?.sources[0]?.blockIndices).toEqual([2]);
    expect(r.time?.value).toBe('14:32');
    // Lower OCR confidence lowers the field confidence.
    expect(r.date!.confidence).toBeLessThan(0.95);
  });

  it('splits multi-line (paragraph) blocks into rows', () => {
    const blocks: TextBlock[] = [
      {
        text: 'Bread\nSUMME',
        frame: { x: 0.1, y: 0.5, width: 0.3, height: 0.04 },
      },
      {
        text: '2,50',
        frame: { x: 0.7, y: 0.5, width: 0.2, height: 0.02 },
      },
      {
        text: '2,50',
        frame: { x: 0.7, y: 0.52, width: 0.2, height: 0.02 },
      },
    ];
    const r = parseReceipt({ blocks });
    expect(r.total?.value).toBe('2.50');
    expect(r.total?.sources[0]).toEqual({
      text: 'SUMME 2,50',
      lineIndex: 1,
      blockIndices: [0, 2],
    });
  });
});

// ─── Real on-device OCR output ───────────────────────────────────────────────

interface OcrFixture {
  description: string;
  metadata: ScanMetadata;
  text?: string;
  blocks: TextBlock[];
}

function readOcr(name: string): OcrFixture {
  return JSON.parse(readFileSync(join(FIXTURES, `${name}.json`), 'utf-8'));
}

/**
 * Expected values were read off the receipts by hand — not copied from the
 * parser's output.
 */
const LEMITEX: Expected = {
  total: '71.00',
  currency: undefined, // no currency is printed on this receipt
  merchant: 'LEMITEX GMBH',
  date: '2025-12-28',
  time: '15:57',
};
const WALMART: Expected = {
  total: '98.21',
  currency: undefined, // no $ is printed on this receipt
  merchant: 'Walmart',
  date: '2017-07-28',
  time: '02:39',
};
const PRIMARK: Expected = {
  total: '8.00',
  currency: 'EUR', // only printed in the survey text ("100 €")
  merchant: 'Primark',
  date: '2025-12-10', // "Datum", not the "bis zum 30.01.2026" return date
  time: '18:05',
};

const REAL_CASES: Array<[string, Expected]> = [
  ['android-v1-mlkit-ocr-optimized-german-playground-receipt', LEMITEX],
  ['android-v2-mlkit-ocr-optimized-german-playground-receipt', LEMITEX],
  ['ios-v1-vnrecognize-ocr-optimized-german-playground-receipt', LEMITEX],
  ['ios-v2-vnrecognize-ocr-optimized-german-playground-receipt', LEMITEX],
  ['android-v1-mlkit-ocr-optimized-walmart-receipt', WALMART],
  ['android-v2-mlkit-ocr-optimized-walmart-receipt', WALMART],
  ['ios-v1-vnrecognize-ocr-optimized-primark-receipt', PRIMARK],
  ['ios-v2-recognizedocuments-ocr-optimized-primark-receipt', PRIMARK],
];

describe('parseReceipt · real device OCR output', () => {
  test.each(REAL_CASES)('%s (blocks)', (name, expected) => {
    const fixture = readOcr(name);
    expectValues(
      parseReceipt({
        blocks: fixture.blocks,
        text: fixture.text,
        metadata: fixture.metadata,
      }),
      expected
    );
  });

  test.each(REAL_CASES.filter(([n]) => !n.includes('-v1-')))(
    '%s (text only)',
    (name, expected) => {
      // V2 text is already line-clustered, so it parses on its own too.
      expectValues(parseReceipt(readOcr(name).text ?? ''), expected);
    }
  );

  it('points the total at blocks that contain the amount', () => {
    const fixture = readOcr('android-v2-mlkit-ocr-optimized-walmart-receipt');
    const r = parseReceipt({ blocks: fixture.blocks });
    const blockTexts = r.total!.sources.flatMap((s) =>
      s.blockIndices.map((i) => fixture.blocks[i]!.text)
    );
    expect(blockTexts.join(' ')).toMatch(/TOTAL\s+98\.21/);
    expect(r.total!.confidence).toBeGreaterThan(0.6);
  });
});
