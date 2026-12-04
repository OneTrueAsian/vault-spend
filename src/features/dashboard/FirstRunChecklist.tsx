import { useRef, useState } from "react";
import { Check } from "lucide-react";

// "meadow-" is the app's earliest name, kept so a dismissed checklist stays dismissed (see themeBootstrap.ts).
const CHECKLIST_DISMISSED_KEY = "meadow-checklist-dismissed";

/** Same try/parse/catch-fallback shape as `loadNavOrder`/`theme` in
 * App.tsx — a per-viewer UI preference, not app data, so it lives in
 * localStorage rather than the database. */
function loadChecklistDismissed(): boolean {
  try {
    return localStorage.getItem(CHECKLIST_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

export type ChecklistStep = { done: boolean; label: string; detail: string; onClick: () => void };

/** The "Get started" card. Remembers (per viewer, in browser storage) that it was dismissed, and hides itself once every step is done. */
export function FirstRunChecklist({ steps, noAccounts = false }: { steps: ChecklistStep[]; noAccounts?: boolean }) {
  const [checklistDismissed, setChecklistDismissed] = useState(loadChecklistDismissed);
  const restoreFocus = useRef(false);
  const next = steps.find((step) => !step.done);

  function setDismissed(dismissed: boolean) {
    restoreFocus.current = true;
    setChecklistDismissed(dismissed);
    try {
      if (dismissed) localStorage.setItem(CHECKLIST_DISMISSED_KEY, "1");
      else localStorage.removeItem(CHECKLIST_DISMISSED_KEY);
    } catch {
      // per-viewer preference only — fine to skip if storage is unavailable
    }
  }

  function focusAfterToggle(button: HTMLButtonElement | null) {
    if (!button || !restoreFocus.current) return;
    restoreFocus.current = false;
    button.focus();
  }

  if (!next) return null;
  // The dismissed flag is shared by every profile, so a profile with no accounts ignores it: a new, empty profile
  // always gets the full card (and has no Dismiss button until it has an account).
  if (checklistDismissed && !noAccounts) return (
    <div className="checklist-resume">
      <button type="button" className="modal-secondary" ref={focusAfterToggle} onClick={() => setDismissed(false)}>
        Resume setup
      </button>
    </div>
  );
  return (
    <div className="card checklist-card">
      <div className="card-head">
        <span className="reports-section-title">Get started</span>
        {!noAccounts && (
          <button type="button" className="status-dismiss" onClick={() => setDismissed(true)} aria-label="Dismiss checklist">
            ×
          </button>
        )}
      </div>
      <ul className="checklist-list">
        {steps.map((step) => (
          <li key={step.label} className={step.done ? "checklist-step checklist-step-done" : "checklist-step"}>
            <button
              type="button"
              className="checklist-step-btn"
              onClick={step.onClick}
              disabled={step.done}
              aria-current={step === next ? "step" : undefined}
              ref={step === next ? focusAfterToggle : undefined}
            >
              <span className="checklist-step-check" aria-hidden="true">{step.done ? <Check /> : null}</span>
              <span className="checklist-step-text">
                <span className="checklist-step-label">{step === next && "Next: "}{step.label}</span>
                <span className="checklist-step-detail">{step.detail}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
