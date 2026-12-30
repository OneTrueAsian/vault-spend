import { ArrowLeftRight } from "lucide-react";
import type { Transaction } from "../../shared/lib/types";
import { AppliedPaymentDetails } from "./AppliedPaymentDetails";
import { ReceiptMark } from "../receipts/ReceiptMark";
import { formatAmount, formatDisplayDate } from "../../shared/lib/format";
import { RowMenu, type RowMenuItem } from "../../shared/ui/RowMenu";

/** One linked transfer shown as a single Transactions row instead of two —
 * "Everyday Checking → High-Yield Savings", with the amount unsigned (money
 * moving between your own accounts isn't a gain or a loss). Built from the
 * outgoing leg and the incoming leg `collapseTransferPairs` paired up.
 * Deliberately not editable inline: to change either side's date, amount or
 * description, unlink it first — the two transactions are then ordinary rows
 * again. Selecting the row selects both legs. Each leg is still its own
 * transaction underneath, though, so each keeps its own note action. */

/** One leg's note, previewed as muted text under the description (it opens the note dialog). The
 * Add/Edit actions themselves live in the row's `⋯` menu, one per leg, each named by its account. */
function LegNotePreview({ leg, role, onEditNote }: { leg: Transaction; role: "outgoing" | "incoming"; onEditNote: (t: Transaction) => void }) {
  if (!leg.notes) return null;
  const preview = leg.notes.length > 28 ? `${leg.notes.slice(0, 28)}…` : leg.notes;
  return (
    <button
      type="button"
      className="transaction-note-preview"
      onClick={() => onEditNote(leg)}
      title={leg.notes}
      aria-label={`Edit note for ${leg.account_name} (${role} leg)`}
    >
      {leg.account_name}: {preview}
    </button>
  );
}

const legNoteItem = (leg: Transaction, onEditNote: (t: Transaction) => void): RowMenuItem => ({
  label: leg.notes ? `Edit note for ${leg.account_name}` : `Add note to ${leg.account_name}`,
  onSelect: () => onEditNote(leg),
});

export function TransferRow({
  out,
  highlighted = false,
  incoming,
  selected,
  onToggleSelected,
  onUnlink,
  onEditNote,
  onReceipts,
  receiptIds,
  showMemberCol,
  narrow,
  detailsOpen,
  onToggleDetails,
}: {
  out: Transaction;
  highlighted?: boolean;
  incoming: Transaction;
  selected: boolean;
  onToggleSelected: () => void;
  onUnlink: () => void;
  /** Each leg is still its own transaction, so notes are edited per leg. */
  onEditNote: (t: Transaction) => void;
  /** Receipts are per leg too; absent where receipts aren't offered (a phone). */
  onReceipts?: (t: Transaction) => void;
  receiptIds?: ReadonlySet<number>;
  /** Whether the ledger shows its Member column; the accounts line spans it so this row lines up. */
  showMemberCol: boolean;
  /** Below the ledger's narrow breakpoint, the account line, Transfer badge,
   * and Source move into an expandable Details panel, same as an ordinary
   * row's Account/Member/Category/Source/Debt do. */
  narrow: boolean;
  detailsOpen: boolean;
  onToggleDetails: () => void;
}) {
  const accountsLine = (
    <span>
      {out.account_name} → {incoming.account_name}
    </span>
  );
  return (
    <>
      <tr data-payment-row={out.id} tabIndex={-1} className={`ledger-row-transfer${selected ? " ledger-row-selected" : ""}${highlighted ? " payment-row-highlight" : ""}`}>
        <td className="select-col">
          <input
            type="checkbox"
            checked={selected}
            onChange={onToggleSelected}
            aria-label={`Select transfer from ${out.account_name} to ${incoming.account_name}`}
          />
        </td>
        <td className="date-col">
          <span className="date-cell">{formatDisplayDate(out.date)}</span>
        </td>
        <td>
          <span className="cell-with-icon" title={`${out.description} → ${incoming.description}`}>
            <span className="row-icon-badge">
              <ArrowLeftRight aria-hidden="true" />
            </span>
            <span>{out.description}</span>
            {(receiptIds?.has(out.id) || receiptIds?.has(incoming.id)) && <ReceiptMark />}
          </span>
          <AppliedPaymentDetails transaction={out} />
          <AppliedPaymentDetails transaction={incoming} />
          {(out.notes || incoming.notes) && (
            <div className="transfer-row-notes">
              <LegNotePreview leg={out} role="outgoing" onEditNote={onEditNote} />
              <LegNotePreview leg={incoming} role="incoming" onEditNote={onEditNote} />
            </div>
          )}
        </td>
        <td className="amount-col">
          <span className="transfer-amount">{formatAmount(incoming.amount)}</span>
        </td>
        {!narrow && (
          <td className="account-col transfer-accounts" colSpan={showMemberCol ? 2 : 1}>
            {accountsLine}
          </td>
        )}
        {!narrow && (
          <td>
            <span className="transfer-badge">Transfer</span>
          </td>
        )}
        {!narrow && <td className="source-col">linked</td>}
        <td className="actions-col">
          {narrow && (
            <button type="button" className="modal-secondary" aria-expanded={detailsOpen} onClick={onToggleDetails}>
              {detailsOpen ? "Hide details" : "Details"}
            </button>
          )}
          <RowMenu
            label={`Actions for the transfer from ${out.account_name} to ${incoming.account_name}`}
            items={[
              { label: "Unlink transfer…", onSelect: onUnlink },
              legNoteItem(out, onEditNote),
              legNoteItem(incoming, onEditNote),
              ...(onReceipts
                ? [out, incoming].map((leg) => ({ label: `Receipts for ${leg.account_name}`, onSelect: () => onReceipts(leg) }))
                : []),
            ]}
          />
        </td>
      </tr>
      {narrow && detailsOpen && (
        <tr className="ledger-details-row">
          <td colSpan={5}>
            <div className="ledger-details">
              <label className="ledger-details-field">
                <span>Accounts</span>
                {accountsLine}
              </label>
              <label className="ledger-details-field">
                <span>Category</span>
                <span className="transfer-badge">Transfer</span>
              </label>
              <label className="ledger-details-field">
                <span>Source</span>
                <span>linked</span>
              </label>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}
