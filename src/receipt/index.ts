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
 * Pure JavaScript: no native code or network. Reads English, German, Spanish,
 * French and Turkish receipts. Without a total label, falls back to the
 * largest amount with low confidence.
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
