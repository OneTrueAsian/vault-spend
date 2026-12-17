import "./BackToDashboardBar.css";

/** On a page opened from a Dashboard card's "Open full report" link: says so and offers the way back. */
export function BackToDashboardBar({ onBack }: { onBack: () => void }) {
  return (
    <div data-dashboard-return role="region" aria-label="Opened from the Dashboard" className="folder-import-notice">
      <span>You came here from the Dashboard.</span>
      <button type="button" className="modal-secondary" data-dashboard-return-back onClick={onBack}>
        ← Back to Dashboard
      </button>
    </div>
  );
}
