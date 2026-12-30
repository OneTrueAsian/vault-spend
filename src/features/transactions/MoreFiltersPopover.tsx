import { useId, useState } from "react";
import { usePopover } from "../../shared/hooks/usePopover";
import { MenuSelect } from "../../shared/ui/MenuSelect";
import { DateField } from "../../shared/ui/DateField";

/** Collapses the Transactions tab's less-frequently-used filters (date range, tag)
 * behind one toggle — same toggle-button/click-outside/panel shape as
 * `AccountFilterDropdown`, reusing its `.account-filter*` CSS classes
 * outright rather than inventing new ones. Search/Category/Account/Member
 * stay immediately visible in the Transactions toolbar; this just keeps the
 * occasional ones a click away instead of permanent visual weight. */
export function MoreFiltersPopover({
  filterFrom,
  onSetFrom,
  filterTo,
  onSetTo,
  filterTag,
  allTags,
  onSetTag,
  onlyWithReceipts = false,
  onSetOnlyWithReceipts,
}: {
  filterFrom: string;
  onSetFrom: (v: string) => void;
  filterTo: string;
  onSetTo: (v: string) => void;
  filterTag: string;
  allTags: string[];
  onSetTag: (v: string) => void;
  onlyWithReceipts?: boolean;
  /** Absent where receipts aren't offered (a phone). */
  onSetOnlyWithReceipts?: (v: boolean) => void;
}) {
  const { open, setOpen, rootRef, triggerRef } = usePopover();
  // Clear all must also drop half-typed text in a date box, which the stored value alone cannot do.
  const [clearCount, setClearCount] = useState(0);
  const fromId = useId();
  const toId = useId();

  const activeCount = [filterFrom !== "", filterTo !== "", filterTag !== "all", onlyWithReceipts].filter(Boolean).length;
  const label = activeCount === 0 ? "More filters" : `${activeCount} filter${activeCount === 1 ? "" : "s"} active`;

  function clearAll() {
    onSetFrom("");
    onSetTo("");
    onSetTag("all");
    onSetOnlyWithReceipts?.(false);
    setClearCount((n) => n + 1);
  }

  return (
    <div className="account-filter" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="account-filter-toggle"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="true"
        aria-expanded={open}
      >
        {label}
        <span className="account-filter-caret">▾</span>
      </button>
      {open && (
        <div className="account-filter-panel more-filters-panel">
          {activeCount > 0 && (
            <div className="account-filter-panel-actions">
              <button type="button" className="modal-secondary" onClick={clearAll}>
                Clear all
              </button>
            </div>
          )}
          <div className="labeled-field" style={{ marginBottom: 8 }}>
            <label className="labeled-field-label" htmlFor={fromId}>From date</label>
            <DateField key={`from-${clearCount}`} id={fromId} value={filterFrom} onChange={onSetFrom} ariaLabel="From date" placeholder="Any date" />
          </div>
          <div className="labeled-field" style={{ marginBottom: 8 }}>
            <label className="labeled-field-label" htmlFor={toId}>To date</label>
            <DateField key={`to-${clearCount}`} id={toId} value={filterTo} onChange={onSetTo} ariaLabel="To date" placeholder="Any date" />
          </div>
          <label className="labeled-field">
            <span className="labeled-field-label">Tag</span>
            <MenuSelect
              ariaLabel="Tag"
              value={filterTag}
              onChange={onSetTag}
              options={[
                { value: "all", label: "All tags" },
                ...allTags.map((tag) => ({ value: tag, label: tag })),
              ]}
            />
          </label>
          {onSetOnlyWithReceipts && (
            <label className="more-filters-check">
              <input type="checkbox" checked={onlyWithReceipts} onChange={(e) => onSetOnlyWithReceipts(e.target.checked)} />
              <span>Has receipts</span>
            </label>
          )}
        </div>
      )}
    </div>
  );
}
