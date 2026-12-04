import "./Transactions.css";
import { useState } from "react";
import type * as React from "react";

import { useKeepOpenWhileFocused } from "./useKeepOpenWhileFocused";
import type { Transaction } from "../../shared/lib/types";

interface TransactionSavedFiltersProps {
  /** Narrow window (VS-158): saved filters fold behind one button, and the review buttons live in the Review menu instead. */
  narrow?: boolean;
  savedFilters: import("../../shared/native/appTypes").SavedTransactionFilter[];
  applySavedFilter: (filter: import("../../shared/native/appTypes").SavedTransactionFilter) => void;
  deleteSavedFilter: (name: string) => void;
  savingFilter: boolean;
  saveCurrentFilter: () => void;
  newFilterName: string;
  setNewFilterName: React.Dispatch<React.SetStateAction<string>>;
  setSavingFilter: React.Dispatch<React.SetStateAction<boolean>>;
  transferCandidatePairs: { out: Transaction; in: Transaction; }[];
  setTransferReviewOpen: React.Dispatch<React.SetStateAction<boolean>>;
  autoLinkedPairs: { out: Transaction; in: Transaction; }[];
  setAutoLinkReviewOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

export function TransactionSavedFilters({
  narrow = false,
  savedFilters,
  applySavedFilter,
  deleteSavedFilter,
  savingFilter,
  saveCurrentFilter,
  newFilterName,
  setNewFilterName,
  setSavingFilter,
  transferCandidatePairs,
  setTransferReviewOpen,
  autoLinkedPairs,
  setAutoLinkReviewOpen,
}: TransactionSavedFiltersProps) {
  const [open, setOpen] = useState(false);
  const keepOpen = useKeepOpenWhileFocused();
  return (
    <div className="saved-filter-bar">
      {narrow && (
        <button
          type="button"
          className="modal-secondary btn-sm"
          aria-expanded={open || keepOpen.focused()}
          aria-controls="saved-filter-items"
          onClick={() => setOpen((v) => !v)}
        >
          {`Saved filters (${savedFilters.length})`} <span className="account-filter-caret">▾</span>
        </button>
      )}
      <div className="saved-filter-items" id="saved-filter-items" hidden={narrow && !open && !keepOpen.focused()} {...keepOpen.props}>
      {savedFilters.map((f) => (
        <span key={f.name} className="saved-filter-chip">
          <button type="button" onClick={() => applySavedFilter(f)} title={`Apply saved filter "${f.name}"`}>
            {f.name}
          </button>
          <button
            type="button"
            className="saved-filter-chip-remove"
            onClick={() => deleteSavedFilter(f.name)}
            aria-label={`Remove saved filter ${f.name}`}
          >
            ×
          </button>
        </span>
      ))}
      {savingFilter ? (
        <form
          className="saved-filter-form"
          onSubmit={(e) => {
            e.preventDefault();
            saveCurrentFilter();
          }}
        >
          <input
            autoFocus
            value={newFilterName}
            onChange={(e) => setNewFilterName(e.target.value)}
            placeholder='e.g. "Uncategorized this month"'
          />
          <button type="submit" className="btn-sm" disabled={!newFilterName.trim()}>
            Save
          </button>
          <button
            type="button"
            className="modal-secondary btn-sm"
            onClick={() => {
              setSavingFilter(false);
              setNewFilterName("");
            }}
          >
            Cancel
          </button>
          {/* VS-68: what the greyed-out Save is waiting for. */}
          {!newFilterName.trim() && <small className="field-problem" role="status" data-filter-name-missing>Enter a name for this filter.</small>}
        </form>
      ) : (
        <button type="button" className="modal-secondary btn-sm" onClick={() => setSavingFilter(true)}>
          + Save current filter
        </button>
      )}
      {!narrow && transferCandidatePairs.length > 0 && (
        <button type="button" className="modal-secondary btn-sm transfer-suggestion" onClick={() => setTransferReviewOpen(true)}>
          ⇄ {transferCandidatePairs.length} possible transfer{transferCandidatePairs.length === 1 ? "" : "s"} — review
        </button>
      )}
      {!narrow && autoLinkedPairs.length > 0 && (
        <button
          type="button"
          className="modal-secondary btn-sm transfer-suggestion"
          data-autolink-review
          onClick={() => setAutoLinkReviewOpen(true)}
        >
          ⇄ {autoLinkedPairs.length} auto-linked — review
        </button>
      )}
      {/* Hidden by request; keep the original selector available to restore.
      <div className="density-toggle" role="group" aria-label="Row density">
        {(["comfortable", "compact"] as TransactionDensity[]).map((d) => (
          <button
            key={d}
            type="button"
            className={transactionDensity === d ? "density-toggle-active" : ""}
            aria-pressed={transactionDensity === d}
            onClick={() => setTransactionDensity(d)}
          >
            {d === "comfortable" ? "Comfortable" : "Compact"}
          </button>
        ))}
      </div>
      */}
      </div>
    </div>
  );
}
