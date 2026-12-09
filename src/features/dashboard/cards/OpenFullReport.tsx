import type { ReportTarget } from "./types";

/** The one link at the foot of a Reports card. */
export function OpenFullReport({ target, onOpen }: { target: ReportTarget; onOpen: (t: ReportTarget) => void }) {
  return (
    <div className="clickable-row" onClick={() => onOpen(target)} title="Open the full report" style={{ marginTop: 4 }}>
      <span className="category-link">Open full report →</span>
    </div>
  );
}
