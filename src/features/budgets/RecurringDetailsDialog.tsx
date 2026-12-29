import { useId, useState, type FormEvent } from "react";
import { type Recurring } from "../../shared/lib/types";
import { isWebAddress } from "../../shared/lib/webAddress";
import { isPhone } from "../../shared/lib/isPhone";
import { ModalShell } from "../../shared/ui/Modal";
import { DateField } from "../../shared/ui/DateField";

export type RecurringDetails = {
  trialEndsOn: string | null;
  noticeDays: number | null;
  remindDays: number | null;
  cancelUrl: string | null;
  note: string | null;
};

/** "" is no value; anything else must be a whole number from 0 to 365. */
function days(text: string): number | null | "bad" {
  if (text.trim() === "") return null;
  const n = Number(text.trim());
  return Number.isInteger(n) && n >= 0 && n <= 365 ? n : "bad";
}

/** Trial, notice, reminder and cancel-page details of one recurring item. All optional, kept on this device. */
export function RecurringDetailsDialog({
  item,
  onCancel,
  onSave,
}: {
  item: Recurring;
  onCancel: () => void;
  onSave: (details: RecurringDetails) => Promise<boolean>;
}) {
  const [trialEndsOn, setTrialEndsOn] = useState(item.trial_ends_on ?? "");
  const [dateUsable, setDateUsable] = useState(true);
  const [notice, setNotice] = useState(item.notice_days?.toString() ?? "");
  const [remind, setRemind] = useState(item.remind_days?.toString() ?? "");
  const [url, setUrl] = useState(item.cancel_url ?? "");
  const [note, setNote] = useState(item.note ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const dateId = useId();

  async function submit(event: FormEvent) {
    event.preventDefault();
    const noticeDays = days(notice);
    const remindDays = days(remind);
    if (noticeDays === "bad" || remindDays === "bad") return setProblem("Enter a number of days from 0 to 365.");
    if (url.trim() !== "" && !isWebAddress(url.trim())) return setProblem("Enter a web address that starts with https:// or http://.");
    if (!dateUsable) return setProblem("Enter the whole trial end date, or clear it.");
    setProblem(null);
    const saved = await onSave({
      trialEndsOn: trialEndsOn || null,
      noticeDays,
      remindDays,
      cancelUrl: url.trim() || null,
      note: note.trim() || null,
    });
    if (saved) onCancel();
  }

  return (
    <ModalShell title={`Trial and renewal: ${item.merchant}`} onCancel={onCancel}>
      <form onSubmit={(e) => void submit(e)} noValidate>
        <div className="modal-field">
          <label htmlFor={dateId}>Free trial ends (optional)</label>
          <DateField id={dateId} value={trialEndsOn} onChange={setTrialEndsOn} ariaLabel="Free trial ends" onValidityChange={setDateUsable} />
        </div>
        <label className="modal-field">
          <span>Days of notice needed to cancel (optional)</span>
          <input inputMode="numeric" value={notice} onChange={(e) => setNotice(e.target.value)} />
        </label>
        <label className="modal-field">
          <span>Remind me this many days before (optional)</span>
          <input inputMode="numeric" value={remind} onChange={(e) => setRemind(e.target.value)} />
          <span className="field-hint">Needs "{isPhone() ? "Remind me about bills" : "Keep Vault Spend running in the tray"}" turned on in Settings.</span>
        </label>
        <label className="modal-field">
          <span>Cancel or help page (optional)</span>
          <input type="url" autoComplete="off" autoCapitalize="none" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
        </label>
        <label className="modal-field">
          <span>Note (optional)</span>
          <textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        {problem && <p className="field-problem" role="alert">{problem}</p>}
        <div className="modal-actions">
          <button type="button" className="modal-secondary" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit">Save</button>
        </div>
      </form>
    </ModalShell>
  );
}
