import { isPhone } from "../lib/isPhone";

/** Flips the sign of a typed amount. Phones only: their number pad has no minus key. */
export function SignToggle({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  if (!isPhone()) return null;
  const negative = value.trim().startsWith("-");
  return (
    <button
      type="button"
      className="modal-secondary sign-toggle"
      aria-label="Minus amount"
      aria-pressed={negative}
      // Pressing it must not take focus from the amount box, which saves when it loses focus.
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => onChange(negative ? value.trim().slice(1) : `-${value.trim()}`)}
    >
      +/−
    </button>
  );
}
