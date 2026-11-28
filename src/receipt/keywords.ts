/**
 * Words must be in `normalize()` form, as they are matched against it: upper
 * case, accents stripped (`ı`/`İ` → `I`, `ş` → `S`).
 */

export function wordsPattern(words: readonly string[]): string {
  return words
    .map((w) =>
      w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[\\s.-]*')
    )
    .join('|');
}

interface WordsOptions {
  prefix?: boolean;
  flags?: string;
}

export function wordsRe(
  words: readonly string[],
  { prefix = false, flags = '' }: WordsOptions = {}
): RegExp {
  const end = prefix ? '' : '(?![A-Z])';
  return new RegExp(`(?<![A-Z])(?:${wordsPattern(words)})${end}`, flags);
}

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

export const TOTAL_MEDIUM_WORDS = [
  'TOTAL',
  'SUMME',
  'GESAMT',
  'TOPLAM',
  'IMPORTE',
] as const;

export const TOTAL_WEAK_WORDS = [
  'BETRAG',
  'MONTANT',
  'AMOUNT',
  'TUTAR',
  'SUM',
] as const;

export const NOT_TOTAL_WORDS = [
  'SUB TOTAL',
  'ZWISCHENSUMME',
  'SOUS TOTAL',
  'ARA TOPLAM',
  'SUMA PARCIAL',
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
  'CHANGE',
  'RUCKGELD',
  'WECHSELGELD',
  'RENDU',
  'MONNAIE',
  'CAMBIO',
  'VUELTO',
  'PARA USTU',
  'TIP',
  'TIPS',
  'GRATUITY',
  'TRINKGELD',
  'POURBOIRE',
  'PROPINA',
  'BAHSIS',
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

export const NET_PREFIX_WORDS = ['NETTO'] as const;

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

/** French `LE` is not listed: it only counts directly before the date. */
export const DATE_LABEL_WORDS = [
  'DATUM',
  'DATE',
  'FECHA',
  'TARIH',
  'DATA',
  'KAUFDATUM',
  'BELEGDATUM',
] as const;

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

export const MONTHS: Readonly<Record<string, number>> = buildMonths([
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
  [1, 'JANUAR'],
  [2, 'FEBRUAR'],
  [3, 'MARZ MAERZ MRZ'],
  [5, 'MAI'],
  [6, 'JUNI'],
  [7, 'JULI'],
  [10, 'OKTOBER OKT'],
  [12, 'DEZEMBER DEZ'],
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

/** Longest first, so `MAYIS` wins over `MAY`. */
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

export const US_STATES = [
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'DC', 'FL', 'GA', 'HI', 'ID',
  'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS', 'MO',
  'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA',
  'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY',
] as const; // prettier-ignore

export const NOT_MERCHANT_WORDS = [
  'TEL',
  'TELEFON',
  'PHONE',
  'FON',
  'FAX',
  'WWW',
  'HTTP',
  'HTTPS',
  'E MAIL',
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

export const STREET_SUFFIXES = [
  'PLATZ',
  'WEG',
  'ALLEE',
  'GASSE',
  'RING',
  'DAMM',
  'UFER',
] as const;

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
