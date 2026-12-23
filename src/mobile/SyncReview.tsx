import "./SyncReview.css";
import { useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ModalShell } from "../shared/ui/Modal";
import { startAgain } from "./AutoSync";
import { errorMessage } from "../shared/lib/errorMessage";
import { formatAmount } from "../shared/lib/format";

type Row = { label: string; phone: string; computer: string; money: boolean };
type Conflict = {
  title: string;
  hold: { reason: string; name?: string; count?: number; review?: { integrity: boolean; reasons: string[] } };
  rows: Row[];
  can_keep_phone: boolean;
  token: string;
};
type Item = {
  operation_id: string;
  sequence: number;
  outcome: { status: "held"; result: Conflict } | { status: "waiting"; result: { on: string } };
};
export type SyncResult = {
  replaced: boolean;
  /** A new copy has arrived and waits to be put in place. */
  ready?: boolean;
  /** Changes held for a decision, and those waiting behind them. */
  waiting: Item[];
  /** Changes the computer can never take. */
  unsent: Array<{ title: string; rows: Row[] }>;
  /** Something to tell the person who asked for this sync. */
  note?: string | null;
};
type Keep = "phone" | "computer";

export const needsReview = (result: SyncResult | null | undefined) => !!result && (!!result.waiting?.length || !!result.unsent?.length);

function why({ hold, can_keep_phone }: Conflict) {
  switch (hold.reason) {
    case "fields_changed":
      return can_keep_phone
        ? "This was changed on your computer too."
        : "This is linked to a transfer or payment on your computer, so the phone's change can't be applied yet.";
    case "balance_review":
      return hold.review?.integrity
        ? "A saved balance on this account is damaged. Repair it on your computer and sync again, or keep your computer's version."
        : `This account has a saved balance that can't be recalculated. ${hold.review?.reasons.join(". ") ?? ""}`;
    case "already_there":
      return `Your computer already has ${hold.count === 1 ? "1 of these transactions" : `${hold.count} of these transactions`}.`;
    case "name_taken":
      return `Your computer already has "${hold.name}", so the phone's can't be added. Keep your computer's, then add yours under another name.`;
    case "missing_reference":
      return "What this change belongs to isn't on your computer.";
    case "linked_transaction":
      return "This transaction is linked to a transfer or payment, which the phone can't change yet.";
    case "move_needs_review":
      return "This change to a moved or reconciled transaction has to be made on your computer.";
    case "no_longer_fits":
      return "The amounts no longer add up with what's on your computer.";
    default:
      return "This is waiting for an earlier change.";
  }
}

const shown = (value: string, money: boolean) => (money && value !== "" && !Number.isNaN(Number(value)) ? formatAmount(value) : value);

function Values({ rows, computer }: { rows: Row[]; computer: boolean }) {
  return (
    <table className="sync-values">
      <thead>
        <tr>
          <th scope="col">Detail</th>
          <th scope="col">On this phone</th>
          {computer && <th scope="col">On your computer</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.label}>
            <th scope="row">{row.label}</th>
            <td>{shown(row.phone, row.money)}</td>
            {computer && <td>{shown(row.computer, row.money)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The sync asks here: nothing changed on both devices is overwritten without an answer. */
export function SyncReview({ initial, onClose }: { initial: SyncResult; onClose: () => void }) {
  const [result, setResult] = useState(initial);
  const [picked, setPicked] = useState<Record<string, Keep>>({});
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  /** Every version of each change the person said yes over, so a second question keeps the first answer. */
  const agreed = useRef<Record<string, string[]>>({});

  const held = result.waiting.flatMap((item) => (item.outcome.status === "held" ? [{ id: item.operation_id, conflict: item.outcome.result }] : []));
  const behind = (id: string) => result.waiting.filter((item) => item.outcome.status === "waiting" && item.outcome.result.on === id).length;

  const send = async (command: string, args?: Record<string, unknown>) => {
    setBusy(true);
    setProblem("");
    try {
      const next = await (args ? invoke<SyncResult>(command, args) : invoke<SyncResult>(command));
      if (next.replaced) {
        startAgain();
      } else if (needsReview(next)) {
        setResult(next);
        setPicked({});
      } else onClose();
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    const choices = held
      .filter(({ id }) => picked[id])
      .map(({ id, conflict }) => {
        const seen = (agreed.current[id] ??= []);
        if (!seen.includes(conflict.token)) seen.push(conflict.token);
        return { operation_id: id, keep: picked[id], seen: [...seen] };
      });
    void send("phone_sync", { automatic: false, choices });
  };

  if (result.unsent.length) {
    const count = result.unsent.length;
    return (
      <ModalShell
        title="Your computer can't take these changes"
        onCancel={onClose}
        dismissOnOverlayClick={false}
        footer={
          <div className="modal-actions">
            <button type="button" className="modal-secondary" disabled={busy} onClick={onClose}>
              Keep them for now
            </button>
            <button type="button" className="modal-primary" disabled={busy} onClick={() => (confirming ? void send("phone_discard_changes") : setConfirming(true))}>
              {confirming ? `Yes, discard ${count} ${count === 1 ? "change" : "changes"}` : "Discard these changes"}
            </button>
          </div>
        }
      >
        <p>
          Your computer's data was restored from a backup, or this phone's access changed. Note anything you still want and enter it on your
          computer. Discarding gets your computer's copy again.
        </p>
        {result.unsent.map((change, index) => (
          <section key={index} className="sync-change">
            <h3>{change.title}</h3>
            <Values rows={change.rows} computer={false} />
          </section>
        ))}
        {problem && <p role="alert">{problem}</p>}
      </ModalShell>
    );
  }

  return (
    <ModalShell
      title="Changes that need your choice"
      onCancel={onClose}
      dismissOnOverlayClick={false}
      footer={
        <div className="modal-actions">
          <button type="button" className="modal-secondary" disabled={busy} onClick={onClose}>
            Decide later
          </button>
          <button type="button" className="modal-primary" disabled={busy || !held.some(({ id }) => picked[id])} onClick={save}>
            Save my choices
          </button>
        </div>
      }
    >
      {held.map(({ id, conflict }) => {
        const waiting = behind(id);
        const choice = (keep: Keep, label: string) => (
          <button
            type="button"
            className={picked[id] === keep ? "modal-primary" : "modal-secondary"}
            aria-pressed={picked[id] === keep}
            disabled={busy}
            onClick={() => setPicked((current) => ({ ...current, [id]: keep }))}
          >
            {label}
          </button>
        );
        return (
          <section key={id} className="sync-change">
            <h3>{conflict.title}</h3>
            <p>{why(conflict)}</p>
            <Values rows={conflict.rows} computer />
            {waiting > 0 && <p>{waiting === 1 ? "1 later change is waiting for this one." : `${waiting} later changes are waiting for this one.`}</p>}
            <div className="settings-actions">
              {conflict.can_keep_phone && choice("phone", "Keep phone's")}
              {choice("computer", "Keep computer's")}
            </div>
          </section>
        );
      })}
      {problem && <p role="alert">{problem}</p>}
    </ModalShell>
  );
}
