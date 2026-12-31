import { Paperclip } from "lucide-react";

/** The ledger's paperclip on a row that has receipts. */
export function ReceiptMark() {
  return (
    <span className="row-receipt-mark" role="img" aria-label="Has receipts" title="Has receipts">
      <Paperclip aria-hidden="true" />
    </span>
  );
}
