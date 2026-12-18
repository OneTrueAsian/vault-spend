import { useEffect, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";

/** A short badge that opens to the full explanation, so it doesn't push every page down. */
function Badge({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="copy-notice" role="note">
      <summary>{label}</summary>
      <p className="modal-message-secondary">{children}</p>
    </details>
  );
}

/** Shown above every page while the phone has a copy of the computer's data open. */
export function ViewOnlyNotice() {
  const [since, setSince] = useState<string | null>(null);
  const [sends, setSends] = useState(false);
  useEffect(() => {
    void invoke<string | null>("phone_copy_date")
      .then(setSince)
      .catch(() => undefined);
    void invoke<boolean>("phone_records_changes")
      .then((value) => setSends(value === true))
      .catch(() => undefined);
  }, []);
  if (sends)
    return (
      <Badge label="From your computer">
        <strong>Copy from your computer.</strong> Changes made here go to your computer when you sync. Some things still have to be changed there.
      </Badge>
    );
  if (!since) return null;
  // The computer writes the time in UTC without saying so.
  const copied = new Date(`${since.replace(" ", "T")}Z`).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  return (
    <Badge label={`View only · ${copied}`}>
      <strong>View only.</strong> Copied from your computer {copied}. Make changes there.
    </Badge>
  );
}
