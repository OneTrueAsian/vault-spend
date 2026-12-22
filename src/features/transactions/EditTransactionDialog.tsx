import { FormEvent, useState } from "react";
import { amountTextProblem } from "../../shared/lib/amountProblem";
import type { Transaction } from "../../shared/lib/types";
import { DateField } from "../../shared/ui/DateField";
import { ModalShell } from "../../shared/ui/Modal";
import { SignToggle } from "../../shared/ui/SignToggle";

/** A transaction's date, description and amount in one place, for people who don't find that the text
 * in a row can be tapped. Only what changed is passed back. */
export function EditTransactionDialog({
  transaction,
  onCancel,
  onSave,
}: {
  transaction: Transaction;
  onCancel: () => void;
  onSave: (changes: { date?: string; description?: string; amount?: string }) => void;
}) {
  const [date, setDate] = useState(transaction.date);
  const [dateUsable, setDateUsable] = useState(true);
  const [description, setDescription] = useState(transaction.description);
  const [amount, setAmount] = useState(transaction.amount);
  const amountError = !amount.trim() ? "Enter an amount." : amountTextProblem(amount);
  const valid = description.trim() !== "" && amountError === null && date !== "" && dateUsable;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!valid) return;
    onSave({
      ...(date !== transaction.date && { date }),
      ...(description.trim() !== transaction.description && { description: description.trim() }),
      ...(amount.trim() !== transaction.amount && { amount: amount.trim() }),
    });
  }

  return (
    <ModalShell title="Edit transaction" onCancel={onCancel}>
      <form onSubmit={handleSubmit}>
        <div className="modal-field">
          <span>Date</span>
          <DateField value={date} onChange={setDate} ariaLabel="Date" required onValidityChange={setDateUsable} />
        </div>
        <label className="modal-field">
          <span>Description</span>
          <input value={description} onChange={(e) => setDescription(e.target.value)} />
          {description.trim() === "" && <span className="field-error">Enter a description.</span>}
        </label>
        <label className="modal-field">
          <span>Amount (minus means money out)</span>
          <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" aria-invalid={amountError !== null} />
          {amountError && <span className="field-error">{amountError}</span>}
        </label>
        <SignToggle value={amount} onChange={setAmount} />
        <div className="modal-actions">
          <button type="button" className="modal-secondary" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" disabled={!valid}>
            Save
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
