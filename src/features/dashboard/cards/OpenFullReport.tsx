import type { KeyboardEvent } from "react";
import type { ReportTarget } from "./types";

/** The one link at the foot of a Reports card. A link to the keyboard too: Tab reaches it, Enter or Space opens it. */
export function OpenFullReport({ target, onOpen }: { target: ReportTarget; onOpen: (t: ReportTarget) => void }) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    onOpen(target);
  };
  return (
    <div className="clickable-row open-full-report" role="link" tabIndex={0} onClick={() => onOpen(target)} onKeyDown={onKeyDown} title="Open the full report" style={{ marginTop: 4 }}>
      <span className="category-link">Open full report →</span>
    </div>
  );
}
