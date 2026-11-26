import {
  parseReceipt,
  type ScanResult,
} from '@hoshomoh/react-native-document-scanner';

export interface ReceiptRow {
  label: string;
  /** The parsed value, or '—' when the receipt did not show it. */
  value: string;
}

const MISSING = '—';

/** The receipt fields the demo shows, in display order. */
export function receiptRows(result: ScanResult): ReceiptRow[] {
  const receipt = parseReceipt(result);
  return [
    { label: 'Merchant', value: receipt.merchant?.value ?? MISSING },
    { label: 'Total', value: receipt.total?.value ?? MISSING },
    { label: 'Currency', value: receipt.currency?.value ?? MISSING },
    { label: 'Date', value: receipt.date?.value ?? MISSING },
    { label: 'Time', value: receipt.time?.value ?? MISSING },
  ];
}
