import { createTransactionClient } from "../../shared/native/transactionReads";

export interface ReceiptInfo {
  id: number;
  transaction_id: number;
  name: string;
  kind: "jpeg" | "png" | "pdf";
  byte_size: number;
  added_at: string;
}

export interface ReceiptPreview {
  page_count: number;
  data_url: string;
}

/** The file endings each stored kind may be saved under; the first is the one to suggest. */
export const RECEIPT_ENDINGS: Record<ReceiptInfo["kind"], string[]> = { jpeg: ["jpg", "jpeg"], png: ["png"], pdf: ["pdf"] };

/** The receipt commands, tied to the profile that is open now: after a switch or lock they are refused. */
export function createReceiptsClient() {
  const client = createTransactionClient();
  return {
    list: (transactionId: number) => client.call<ReceiptInfo[]>("list_receipts", { transactionId }, true),
    add: (transactionId: number, path: string) => client.call<ReceiptInfo>("add_receipt", { transactionId, path }),
    preview: (receiptId: number, page: number) => client.call<ReceiptPreview>("receipt_preview", { receiptId, page }),
    saveCopy: (receiptId: number, destination: string) => client.call<void>("save_receipt_copy", { receiptId, destination }),
    remove: (receiptId: number) => client.call<void>("remove_receipt", { receiptId }),
    ids: () => client.call<number[]>("transaction_ids_with_receipts", {}, true),
    dispose: client.dispose,
  };
}
