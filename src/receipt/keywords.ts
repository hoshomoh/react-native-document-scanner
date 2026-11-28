/**
 * Every word list the parser recognises, in English, German, French,
 * Spanish and Turkish. Words are written in normalised form: upper case,
 * accents stripped (`À` → `A`, `Ü` → `U`, `ı`/`İ` → `I`, `ş` → `S`).
 * A space in a word matches any run of spaces, dots or hyphens, so
 * `SUB TOTAL` also matches `SUBTOTAL`, `SUB-TOTAL` and `SUB. TOTAL`.
 */

/** Regex source matching any of the words (no word boundaries). */
export function wordsPattern(words: readonly string[]): string {
  return words
    .map((w) =>
      w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[\\s.-]*')
    )
    .join('|');
}

interface WordsOptions {
  /** Match words that continue with more letters (`NETTO` matches `NETTOBETRAG`). */
  prefix?: boolean;
  /** RegExp flags, e.g. `'g'` for replace/matchAll. */
  flags?: string;
}

/** Regex matching any of the words as whole words. */
export function wordsRe(
  words: readonly string[],
  { prefix = false, flags = '' }: WordsOptions = {}
): RegExp {
  const end = prefix ? '' : '(?![A-Z])';
  return new RegExp(`(?<![A-Z])(?:${wordsPattern(words)})${end}`, flags);
}

// ─── Total ───────────────────────────────────────────────────────────────────

/** Unambiguous "amount to pay" labels. */
export const TOTAL_STRONG_WORDS = [
  'GRAND TOTAL',
  'TOTAL DUE',
  'AMOUNT DUE',
  'BALANCE DUE',
  'TOTAL TO PAY',
  'AMOUNT PAYABLE',
  'TOTAL PAYABLE',
  'ZU ZAHLEN',
  'GESAMTBETRAG',
  'GESAMTSUMME',
  'ENDSUMME',
  'ENDBETRAG',
  'RECHNUNGSBETRAG',
  'TOTAL A PAYER',
  'NET A PAYER',
  'MONTANT A PAYER',
  'TOTAL TTC',
  'TOTAL A PAGAR',
  'IMPORTE TOTAL',
  'TOTAL IMPORTE',
  'IMPORTE A PAGAR',
  'GENEL TOPLAM',
  'TOPLAM TUTAR',
  'ODENECEK',
] as const;

/** The usual one-word total labels. */
export const TOTAL_MEDIUM_WORDS = [
  'TOTAL',
  'SUMME',
  'GESAMT',
  'TOPLAM',
  'IMPORTE',
] as const;

/** Generic "amount" labels, used only when nothing better is printed. */
export const TOTAL_WEAK_WORDS = [
  'BETRAG',
  'MONTANT',
  'AMOUNT',
  'TUTAR',
  'SUM',
] as const;

/** Labels whose amount is NOT the total, even when they say "total". */
export const NOT_TOTAL_WORDS = [
  // Subtotals
  'SUB TOTAL',
  'ZWISCHENSUMME',
  'SOUS TOTAL',
  'ARA TOPLAM',
  'SUMA PARCIAL',
  // Tax
  'TAX',
  'TAXES',
  'VAT',
  'GST',
  'HST',
  'PST',
  'MWST',
  'UST',
  'STEUER',
  'TVA',
  'HT',
  'IVA',
  'IGIC',
  'KDV',
  'TOPKDV',
  'BASE IMPONIBLE',
  // Change
  'CHANGE',
  'RUCKGELD',
  'WECHSELGELD',
  'RENDU',
  'MONNAIE',
  'CAMBIO',
  'VUELTO',
  'PARA USTU',
  // Tip
  'TIP',
  'TIPS',
  'GRATUITY',
  'TRINKGELD',
  'POURBOIRE',
  'PROPINA',
  'BAHSIS',
  // Tendered
  'CASH',
  'BAR',
  'GEGEBEN',
  'GEG',
  'TENDERED',
  'TEND',
  'ESPECES',
  'EFECTIVO',
  'ENTREGADO',
  'NAKIT',
  // Discounts & savings
  'DISCOUNT',
  'SAVINGS',
  'SAVED',
  'COUPON',
  'RABATT',
  'NACHLASS',
  'REMISE',
  'DESCUENTO',
  'AHORRO',
  'INDIRIM',
] as const;

/** Item-count labels ("ITEMS SOLD 25", "Total items: 3"). */
export const COUNT_WORDS = [
  'ITEMS',
  'ITEM',
  'QTY',
  'QUANTITY',
  'ARTIKEL',
  'ANZAHL',
  'POSITIONEN',
  'ARTICLES',
  'ARTICULOS',
  'ADET',
  'URUN',
] as const;

/** Net amounts before tax — matched as a prefix ("Nettoumsatz", "Nettobetrag"). */
export const NET_PREFIX_WORDS = ['NETTO'] as const;

/** Markers saying tax is already *included* in the line's amount. */
export const TAX_INCLUDED_WORDS = [
  'INKL',
  'INKLUSIVE',
  'INCL',
  'INCLUDED',
  'INCLUDING',
  'INCLUSIVE',
  'INCLUIDO',
  'INCLUIDA',
  'INCLUS',
  'INCLUSE',
  'INCLUSES',
  'ENTHALTEN',
  'ENTH',
  'AFTER',
  'WITH',
  'W/',
  'TTC',
  'DAHIL',
] as const;

/** Tax words, removed from a line before re-checking a tax-included total. */
export const TAX_WORDS = [
  'TAX',
  'VAT',
  'MWST',
  'UST',
  'TVA',
  'IVA',
  'KDV',
  'STEUER',
] as const;

// ─── Date & time ─────────────────────────────────────────────────────────────

/** Labels in front of the purchase date. (French `le` is handled separately: it only counts directly before the date.) */
export const DATE_LABEL_WORDS = [
  'DATUM',
  'DATE',
  'FECHA',
  'TARIH',
  'DATA',
  'KAUFDATUM',
  'BELEGDATUM',
] as const;

/** Words before dates that are not the purchase date (return windows, expiry, …). */
export const DATE_PENALTY_WORDS = [
  'BIS',
  'UNTIL',
  'VALID',
  'GULTIG',
  'EXPIRES',
  'EXPIRY',
  'EXP',
  'RETURN',
  'RETURNS',
  'RETOUR',
  'RUCKGABE',
  'UMTAUSCH',
  'ERSTATTUNG',
  'BEST BEFORE',
  'MHD',
  'HASTA',
  'VALIDO',
  'JUSQU',
  'AVANT',
  'GECERLI',
  'IADE',
] as const;

export const TIME_LABEL_WORDS = [
  'ZEIT',
  'UHRZEIT',
  'TIME',
  'HORA',
  'HEURE',
  'SAAT',
] as const;

/** Month names and abbreviations → month number. */
export const MONTHS: Readonly<Record<string, number>> = buildMonths([
  // English
  [1, 'JANUARY JAN'],
  [2, 'FEBRUARY FEB'],
  [3, 'MARCH MAR'],
  [4, 'APRIL APR'],
  [5, 'MAY'],
  [6, 'JUNE JUN'],
  [7, 'JULY JUL'],
  [8, 'AUGUST AUG'],
  [9, 'SEPTEMBER SEPT SEP'],
  [10, 'OCTOBER OCT'],
  [11, 'NOVEMBER NOV'],
  [12, 'DECEMBER DEC'],
  // German
  [1, 'JANUAR'],
  [2, 'FEBRUAR'],
  [3, 'MARZ MAERZ MRZ'],
  [5, 'MAI'],
  [6, 'JUNI'],
  [7, 'JULI'],
  [10, 'OKTOBER OKT'],
  [12, 'DEZEMBER DEZ'],
  // French
  [1, 'JANVIER JANV'],
  [2, 'FEVRIER FEVR FEV'],
  [3, 'MARS'],
  [4, 'AVRIL AVR'],
  [6, 'JUIN'],
  [7, 'JUILLET JUIL'],
  [8, 'AOUT'],
  [9, 'SEPTEMBRE'],
  [10, 'OCTOBRE'],
  [11, 'NOVEMBRE'],
  [12, 'DECEMBRE'],
  // Spanish
  [1, 'ENERO ENE'],
  [2, 'FEBRERO'],
  [3, 'MARZO'],
  [4, 'ABRIL ABR'],
  [5, 'MAYO'],
  [6, 'JUNIO'],
  [7, 'JULIO'],
  [8, 'AGOSTO AGO'],
  [9, 'SEPTIEMBRE SETIEMBRE SET'],
  [10, 'OCTUBRE'],
  [11, 'NOVIEMBRE'],
  [12, 'DICIEMBRE DIC'],
  // Turkish
  [1, 'OCAK'],
  [2, 'SUBAT'],
  [3, 'MART'],
  [4, 'NISAN'],
  [5, 'MAYIS'],
  [6, 'HAZIRAN'],
  [7, 'TEMMUZ'],
  [8, 'AGUSTOS'],
  [9, 'EYLUL'],
  [10, 'EKIM'],
  [11, 'KASIM'],
  [12, 'ARALIK'],
]);

/** Regex alternation of all month names, longest first (so `MAYIS` wins over `MAY`). */
export const MONTH_PATTERN = Object.keys(MONTHS)
  .sort((a, b) => b.length - a.length)
  .join('|');

function buildMonths(
  table: ReadonlyArray<readonly [number, string]>
): Record<string, number> {
  const months: Record<string, number> = {};
  for (const [month, names] of table) {
    for (const name of names.split(' ')) {
      months[name] = month;
    }
  }
  return months;
}

/** US state codes — a "CA 95815" ZIP line marks a US receipt (month-first dates). */
export const US_STATES = [
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID',
  'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO',
  'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA',
  'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY',
] as const; // prettier-ignore

// ─── Merchant ────────────────────────────────────────────────────────────────

/** Lines that are never the shop name: contact details, tax ids, receipt furniture, greetings. */
export const NOT_MERCHANT_WORDS = [
  // Contact & web
  'TEL',
  'TELEFON',
  'PHONE',
  'FON',
  'FAX',
  'WWW',
  'HTTP',
  'HTTPS',
  'E MAIL',
  // Tax ids
  'UST ID',
  'UST IDNR',
  'UST TD',
  'STEUER NR',
  'ST NR',
  'VAT',
  'TVA',
  'SIRET',
  'SIREN',
  'NIF',
  'CIF',
  'VKN',
  'VERGI',
  'TAX ID',
  'ABN',
  // Receipt furniture
  'RECEIPT',
  'KASSENBON',
  'BON',
  'BELEG',
  'RECHNUNG',
  'QUITTUNG',
  'INVOICE',
  'FACTURA',
  'TICKET',
  'RECU',
  'FATURA',
  'FIS',
  'KOPIE',
  'COPY',
  'DUPLICATE',
  'DUPLICATA',
  'ORIGINAL',
  'KASSE',
  'CASHIER',
  'KASSIERER',
  'OPERATOR',
  'MANAGER',
  'TERMINAL',
  'TRANS',
  'TRANSACTION',
  'TABLE',
  'TISCH',
  'MESA',
  // Greetings
  'WELCOME',
  'WILLKOMMEN',
  'BIENVENUE',
  'BIENVENIDO',
  'BIENVENIDOS',
  'HOS GELDINIZ',
  'THANK YOU',
  'THANKS',
  'DANKE',
  'VIELEN DANK',
  'MERCI',
  'GRACIAS',
  'TESEKKUR',
  'TESEKKURLER',
] as const;

/** Street suffixes glued to a German street name ("Kennedyplatz 2", "Lindenallee 12"). */
export const STREET_SUFFIXES = [
  'PLATZ',
  'WEG',
  'ALLEE',
  'GASSE',
  'RING',
  'DAMM',
  'UFER',
] as const;

/** Standalone street words (only count on a line that also has a number). */
export const STREET_WORDS = [
  'STREET',
  'ST.',
  'AVE',
  'AVENUE',
  'RD',
  'ROAD',
  'DR',
  'DRIVE',
  'BLVD',
  'BOULEVARD',
  'LANE',
  'LN',
  'WAY',
  'HWY',
  'HIGHWAY',
  'SUITE',
  'STE',
  'PLAZA',
  'CALLE',
  'C/',
  'AVDA',
  'AV.',
  'PASEO',
  'RUE',
  'BD',
  'CHEMIN',
  'ROUTE',
  'CADDE',
  'CAD',
  'CAD.',
  'CD.',
  'SOKAK',
  'SOK.',
  'SK.',
  'MAH.',
  'MAHALLESI',
  'BULVAR',
  'PLOT',
  'P.O. BOX',
  'PO BOX',
] as const;
