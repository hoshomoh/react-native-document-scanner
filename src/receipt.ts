/**
 * Receipt parser entry point. The implementation lives in `./receipt/`:
 * `lines` (rebuilding lines from text or blocks), `facts` (dates, times,
 * amounts and currencies found on each line), and one module per field —
 * `total`, `receiptCurrency`, `merchant`, `purchaseDate`.
 */
export {
  parseReceipt,
  DateOrder,
  type ParsedReceipt,
  type ParseReceiptOptions,
  type ReceiptField,
  type ReceiptFieldSource,
  type ReceiptInput,
} from './receipt/index';
