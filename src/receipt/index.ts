import { analyzeLine } from './facts';
import { buildLines } from './lines';
import { findMerchant } from './merchant';
import {
  findPurchaseDate,
  findPurchaseTime,
  readsMonthFirst,
} from './purchaseDate';
import { findCurrency } from './receiptCurrency';
import { findTotal } from './total';
import type {
  ParsedReceipt,
  ParseReceiptOptions,
  ReceiptField,
  ReceiptInput,
} from './types';

export { DateOrder } from './types';
export type {
  ParsedReceipt,
  ParseReceiptOptions,
  ReceiptField,
  ReceiptFieldSource,
  ReceiptInput,
} from './types';

/**
 * Extracts the total, currency, merchant, date and time from a receipt's OCR
 * output. Pure function — no native code, no network — so it can be unit
 * tested anywhere and run on text from any OCR engine.
 *
 * Understands receipts in English, German, Spanish, French and Turkish:
 * - **Total**: picks the amount labelled `TOTAL`, `SUMME`, `ZU ZAHLEN`,
 *   `TOTAL À PAYER`, `IMPORTE`, `TOPLAM`, … (on the same line or the next),
 *   and ignores subtotal, tax, change, tip, tendered-cash and discount
 *   lines. Refunds come out negative (`"-12.00"`). Falls back to the largest
 *   amount on the receipt, with low confidence, when no total label is found.
 * - **Amounts**: `46,20`, `46.20`, `1.234,56`, `1,234.56`, `1 234,56`,
 *   `1'234.56`, with currency symbols/codes before or after.
 * - **Dates**: `22.11.2026`, `22/11/2026`, `2026-11-22`, `22.11.26`,
 *   `Nov 22, 2026`, `22. November 2026`, `22 Kasım 2026`, …; dates labelled
 *   `Datum`/`Date`/`Fecha`/`Tarih` win, and refund/expiry dates are avoided.
 * - **Times**: `14:32`, `14:32:05`, `2:32 PM`, `14.32 Uhr`, `SAAT 18.20`, `20h15`.
 *
 * @param input   OCR text, or a `ScanResult` from `scanDocuments` / `processDocuments`.
 * @param options See {@link ParseReceiptOptions}.
 * @returns The fields that were found. Missing fields are omitted.
 *
 * @example
 * const [page] = await scanDocuments({ includeText: true });
 * const receipt = parseReceipt(page);
 * if (receipt.total && receipt.total.confidence > 0.6) {
 *   form.setAmount(receipt.total.value); // "46.20"
 * }
 */
export function parseReceipt(
  input: ReceiptInput,
  options: ParseReceiptOptions = {}
): ParsedReceipt {
  const facts = buildLines(input).map(analyzeLine);
  if (facts.length === 0) {
    return {};
  }

  const total = findTotal(facts);
  const currency = findCurrency(facts, total);
  const merchant = findMerchant(facts);
  const monthFirst = readsMonthFirst(currency, facts);
  const date = findPurchaseDate(facts, options.dateOrder, monthFirst);
  const time = findPurchaseTime(facts, date?.lineIndex);

  return withoutMissing({
    total: total?.field,
    currency: currency?.field,
    merchant,
    date: date?.field,
    time,
  });
}

/** Drops fields that were not found, so they are absent rather than `undefined`. */
function withoutMissing(
  fields: Record<keyof ParsedReceipt, ReceiptField | undefined>
): ParsedReceipt {
  const receipt: ParsedReceipt = {};
  for (const [key, field] of Object.entries(fields)) {
    if (field) {
      receipt[key as keyof ParsedReceipt] = field;
    }
  }
  return receipt;
}
