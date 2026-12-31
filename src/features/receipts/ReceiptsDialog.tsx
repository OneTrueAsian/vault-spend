import "./ReceiptsDialog.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { ModalShell } from "../../shared/ui/Modal";
import type { Transaction } from "../../shared/lib/types";
import { errorMessage } from "../../shared/lib/errorMessage";
import { createReceiptsClient, pickReceiptFile, RECEIPT_ENDINGS, type ReceiptInfo, type ReceiptPreview } from "./receiptsClient";

function formatSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** The stored file can differ from the picked one (a large photo is shrunk to JPEG), so its ending follows what is stored. */
function suggestedName(receipt: ReceiptInfo): string {
  const endings = RECEIPT_ENDINGS[receipt.kind];
  const dot = receipt.name.lastIndexOf(".");
  if (dot > 0 && endings.includes(receipt.name.slice(dot + 1).toLowerCase())) return receipt.name;
  return `${dot > 0 ? receipt.name.slice(0, dot) : receipt.name}.${endings[0]}`;
}

/** The receipts attached to one transaction. Pictures live only in this window's memory. */
export function ReceiptsDialog({
  transaction,
  isProtected,
  onClose,
  onChanged,
}: {
  transaction: Transaction;
  /** A saved copy of a protected profile's receipt is not protected, so that is said first. */
  isProtected: boolean;
  onClose: () => void;
  /** A receipt was added or removed. */
  onChanged: () => void;
}) {
  const client = useRef<ReturnType<typeof createReceiptsClient> | null>(null);
  const [receipts, setReceipts] = useState<ReceiptInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // What is happening or has just happened: a large photo takes a few seconds, and a saved copy is otherwise silent.
  const [note, setNote] = useState("");
  const addButton = useRef<HTMLButtonElement>(null);
  const [viewing, setViewing] = useState<{ receipt: ReceiptInfo; page: number; preview: ReceiptPreview | null } | null>(null);
  const [asking, setAsking] = useState<{ receipt: ReceiptInfo; what: "remove" | "save" } | null>(null);
  const wanted = useRef(0);

  const fail = useCallback((e: unknown) => setError(errorMessage(e)), []);
  const reload = useCallback(async () => {
    const bound = client.current;
    if (bound) setReceipts(await bound.list(transaction.id));
  }, [transaction.id]);

  useEffect(() => {
    const bound = createReceiptsClient();
    client.current = bound;
    reload().catch(fail);
    return () => bound.dispose();
  }, [reload, fail]);

  /** One change or file dialog at a time; its failure is shown in the window. */
  async function run(work: (bound: ReturnType<typeof createReceiptsClient>) => Promise<void>) {
    const bound = client.current;
    if (!bound) return;
    setBusy(true);
    setError(null);
    setNote("");
    setAsking(null);
    try {
      await work(bound);
    } catch (e) {
      setNote("");
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  // The button that started a change is disabled or gone by the time it ends, which would leave the keyboard nowhere.
  const wasBusy = useRef(false);
  useEffect(() => {
    const active = document.activeElement;
    if (wasBusy.current && !busy && (!active || active === document.body || active.getAttribute("role") === "dialog")) {
      addButton.current?.focus();
    }
    wasBusy.current = busy;
  }, [busy]);

  const add = () =>
    run(async (bound) => {
      const path = await pickReceiptFile();
      if (path === null) return;
      setNote("Adding receipt…");
      await bound.add(transaction.id, path);
      onChanged();
      await reload();
      setNote("");
    });

  const remove = (receipt: ReceiptInfo) =>
    run(async (bound) => {
      await bound.remove(receipt.id);
      if (viewing?.receipt.id === receipt.id) {
        wanted.current++;
        setViewing(null);
      }
      onChanged();
      await reload();
    });

  const saveCopy = (receipt: ReceiptInfo) =>
    run(async (bound) => {
      const destination = await save({
        defaultPath: suggestedName(receipt),
        filters: [{ name: "Receipt", extensions: RECEIPT_ENDINGS[receipt.kind] }],
      });
      if (!destination) return;
      await bound.saveCopy(receipt.id, destination);
      setNote("Copy saved.");
    });

  async function view(receipt: ReceiptInfo, page: number) {
    const bound = client.current;
    if (!bound) return;
    // A slower reply for an earlier choice must not replace the later one.
    const request = ++wanted.current;
    setError(null);
    // Only the finished message goes; one saying a receipt is still being added stays.
    setNote((now) => (now === "Copy saved." ? "" : now));
    setViewing((now) =>({ receipt, page, preview: now?.receipt.id === receipt.id ? now.preview : null }));
    try {
      const preview = await bound.preview(receipt.id, page);
      if (request === wanted.current) setViewing({ receipt, page, preview });
    } catch (e) {
      if (request !== wanted.current) return;
      setViewing(null);
      fail(e);
    }
  }

  const pages = viewing?.preview?.page_count ?? 1;

  return (
    <ModalShell
      title={`Receipts for "${transaction.description}"`}
      onCancel={onClose}
      wide
      footer={
        <>
          {/* Beside the buttons, so a tall picture scrolled down can't hide them. */}
          {error && (
            <p className="launch-error-problem" role="alert">
              {error}
            </p>
          )}
          <p className="receipt-note" role="status">
            {note}
          </p>
          <div className="modal-actions">
            <button type="button" className="modal-secondary" onClick={onClose}>
              Close
            </button>
            <button type="button" ref={addButton} onClick={() => void add()} disabled={busy}>
              Add receipt
            </button>
          </div>
        </>
      }
    >
      {receipts?.length === 0 && <p className="modal-message-secondary">No receipts yet.</p>}
      {receipts && receipts.length > 0 && (
        <ul className="receipt-list">
          {receipts.map((receipt) => (
            <li key={receipt.id}>
              <span className="receipt-name" title={receipt.name}>
                {receipt.name}
              </span>
              <span className="receipt-size">{formatSize(receipt.byte_size)}</span>
              <span className="receipt-actions">
                <button type="button" className="modal-secondary" aria-label={`View ${receipt.name}`} onClick={() => void view(receipt, 0)}>
                  View
                </button>
                <button
                  type="button"
                  className="modal-secondary"
                  aria-label={`Save a copy of ${receipt.name}`}
                  disabled={busy}
                  onClick={() => {
                    setNote("");
                    if (isProtected) setAsking({ receipt, what: "save" });
                    else void saveCopy(receipt);
                  }}
                >
                  Save a copy
                </button>
                <button
                  type="button"
                  className="modal-secondary"
                  aria-label={`Remove ${receipt.name}`}
                  disabled={busy}
                  onClick={() => {
                    setNote("");
                    setAsking({ receipt, what: "remove" });
                  }}
                >
                  Remove
                </button>
              </span>
              {asking?.receipt.id === receipt.id && (
                <div className="receipt-question">
                  <span>
                    {asking.what === "remove"
                      ? "Remove this receipt? Older backups will still have it."
                      : "The saved copy won't be password protected. Anyone who can open it can read it."}
                  </span>
                  <button
                    type="button"
                    className="modal-secondary"
                    onClick={() => {
                      setAsking(null);
                      addButton.current?.focus();
                    }}
                  >
                    {asking.what === "remove" ? "Keep it" : "Cancel"}
                  </button>
                  {asking.what === "remove" ? (
                    <button type="button" className="btn-danger" onClick={() => void remove(receipt)}>
                      Remove receipt
                    </button>
                  ) : (
                    <button type="button" onClick={() => void saveCopy(receipt)}>
                      Save the copy
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {viewing && (
        <div className="receipt-preview">
          {pages > 1 && (
            <div className="receipt-pages">
              <button type="button" className="modal-secondary" disabled={viewing.page === 0} onClick={() => void view(viewing.receipt, viewing.page - 1)}>
                Previous page
              </button>
              <span>
                Page {viewing.page + 1} of {pages}
              </span>
              <button
                type="button"
                className="modal-secondary"
                disabled={viewing.page >= pages - 1}
                onClick={() => void view(viewing.receipt, viewing.page + 1)}
              >
                Next page
              </button>
            </div>
          )}
          {viewing.preview ? (
            <img src={viewing.preview.data_url} alt={`${viewing.receipt.name}${pages > 1 ? `, page ${viewing.page + 1}` : ""}`} />
          ) : (
            <p className="modal-message-secondary">Opening…</p>
          )}
        </div>
      )}
    </ModalShell>
  );
}
