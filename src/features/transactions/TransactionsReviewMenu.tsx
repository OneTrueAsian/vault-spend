import "./Transactions.css";
import { usePopover } from "../../shared/hooks/usePopover";

export interface ReviewMenuItem {
  id: string;
  label: string;
  /** Shown instead of `label` (and without a count) while this queue is switched on. */
  activeLabel?: string;
  count: number;
  active?: boolean;
  disabled?: boolean;
  attrs?: Record<string, string>;
  onSelect: () => void;
}

/** Narrow windows: one compact button in place of the separate review buttons and lines above the table
 * (review inbox, needs a category, possible transfers, auto-linked, folder activity). Lists every queue
 * that has something waiting, or is switched on, with its count. */
export function TransactionsReviewMenu({ items }: { items: ReviewMenuItem[] }) {
  const { open, setOpen, rootRef, triggerRef } = usePopover();
  const shown = items.filter((i) => i.count > 0 || i.active);
  if (shown.length === 0) return null;
  const total = shown.reduce((sum, i) => sum + i.count, 0);
  return (
    <div className="account-filter review-menu" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="account-filter-toggle"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="true"
        aria-expanded={open}
      >
        {total > 0 ? `Review (${total})` : "Review"}
        <span className="account-filter-caret">▾</span>
      </button>
      {open && (
        <div className="account-filter-panel review-menu-panel">
          {shown.map((item) => (
            <button
              key={item.id}
              type="button"
              className="more-menu-item review-menu-item"
              aria-pressed={item.active === undefined ? undefined : item.active}
              disabled={item.disabled}
              {...item.attrs}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
            >
              {item.active && item.activeLabel ? item.activeLabel : `${item.label} (${item.count})`}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
