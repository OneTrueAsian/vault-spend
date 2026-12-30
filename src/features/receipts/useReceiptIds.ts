import { useCallback, useEffect, useRef, useState } from "react";
import { createReceiptsClient } from "./receiptsClient";

/** The transactions that have a receipt. Read again when `rows` changes (delete, undo, import, profile refresh). */
export function useReceiptIds(rows: unknown): { ids: ReadonlySet<number>; reload: () => void } {
  const client = useRef<ReturnType<typeof createReceiptsClient> | null>(null);
  const [ids, setIds] = useState<ReadonlySet<number>>(new Set());

  const reload = useCallback(() => {
    client.current
      ?.ids()
      // A failed read keeps the last answer; the receipts window reports its own errors.
      .then((found) => {
        if (Array.isArray(found)) setIds(new Set(found));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const bound = createReceiptsClient();
    client.current = bound;
    return () => bound.dispose();
  }, []);
  useEffect(() => reload(), [rows, reload]);

  return { ids, reload };
}
