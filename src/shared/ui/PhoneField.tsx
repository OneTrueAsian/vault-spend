import type { ReactNode } from "react";
import { isPhone } from "../lib/isPhone";
import type { Direction } from "../lib/transactionDirection";

/** A visible name above a control. Phones only: a filled-in box has no placeholder left to say what it is,
 * and the computer's compact forms keep their layout. */
export function PhoneField({ label, children }: { label: string; children: ReactNode }) {
  if (!isPhone()) return <>{children}</>;
  return (
    <div className="bucket-new-field">
      <span>{label}</span>
      {children}
    </div>
  );
}

/** The Money out / Money in switch, for phones: their number pad has no minus key. */
export function PhoneDirection({ direction, onChange, labels }: { direction: Direction; onChange: (d: Direction) => void; labels: [out: string, into: string] }) {
  if (!isPhone()) return null;
  return (
    <div className="view-toggle direction-toggle" role="radiogroup" aria-label="Direction">
      {(["out", "in"] as const).map((d, i) => (
        <button key={d} type="button" role="radio" aria-checked={direction === d} data-direction={d} className={direction === d ? "view-toggle-active" : ""} onClick={() => onChange(d)}>
          {labels[i]}
        </button>
      ))}
    </div>
  );
}
