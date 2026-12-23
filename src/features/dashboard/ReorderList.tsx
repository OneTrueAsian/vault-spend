import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { MenuSelect } from "../../shared/ui/MenuSelect";
import type { WidgetId } from "../../shared/lib/dashboardLayout";
import { moveBefore, moveByStep, moveToTop } from "./widgetOrder";

// The reorder list that takes the place of the card grid while the window is narrow and Customize is on (VS-151).
// Dragging is hard on a phone-width window, so every card is a row with its title and buttons that do the same moves.
// It holds no order of its own: it reads the saved one and hands every finished move to onCommit.

/** The window width, in px, at or below which the list replaces the cards (the app's phone width for narrow pages). */
export const REORDER_LIST_MAX_WIDTH = 600;
const REORDER_LIST_QUERY = `(max-width: ${REORDER_LIST_MAX_WIDTH}px)`;

/** True while the window is narrow enough for the reorder list. Follows the window as it is resized. */
export function useNarrowWindow(): boolean {
  const [narrow, setNarrow] = useState(() => window.matchMedia?.(REORDER_LIST_QUERY).matches ?? false);
  useEffect(() => {
    const query = window.matchMedia?.(REORDER_LIST_QUERY);
    if (!query) return;
    const onChange = () => setNarrow(query.matches);
    onChange();
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return narrow;
}

type Control = "up" | "down" | "top" | "menu";
// When the control just used has nothing left to do (To top on a card that is now first), focus moves to the next one that has.
const FOCUS_FALLBACK: Control[] = ["down", "up", "menu"];

export function ReorderList({ order, isHidden, labelOf, onCommit, onRemove, detailControl }: {
  order: WidgetId[];
  isHidden: (id: WidgetId) => boolean;
  labelOf: (id: WidgetId) => string;
  onCommit: (next: WidgetId[], movedId: WidgetId) => void;
  onRemove: (id: WidgetId) => void;
  detailControl?: (id: WidgetId) => ReactNode;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const pendingFocus = useRef<{ id: WidgetId; control: Control } | null>(null);
  // Where the removed row was: its Remove button is gone, so focus goes to whichever row now holds that place.
  const pendingRemoveFocus = useRef<number | null>(null);
  const [, redraw] = useState(0);
  const visible = order.filter((id) => !isHidden(id));

  // A moved row is re-inserted in the page, which drops focus; put it back once the new order is drawn.
  useLayoutEffect(() => {
    const removedAt = pendingRemoveFocus.current;
    if (removedAt !== null) {
      pendingRemoveFocus.current = null;
      const buttons = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('[data-reorder-control="remove"]') ?? []);
      (buttons[Math.min(removedAt, buttons.length - 1)] ?? listRef.current)?.focus();
      return;
    }
    const pending = pendingFocus.current;
    if (!pending) return;
    pendingFocus.current = null;
    const row = Array.from(listRef.current?.querySelectorAll<HTMLElement>("[data-reorder-id]") ?? []).find((r) => r.dataset.reorderId === pending.id);
    for (const control of [pending.control, ...FOCUS_FALLBACK]) {
      const el = row?.querySelector<HTMLButtonElement>(`[data-reorder-control="${control}"]`);
      if (el && !el.disabled) {
        el.focus();
        return;
      }
    }
  });

  function commit(next: WidgetId[], id: WidgetId, control: Control) {
    // A move that leaves the visible cards in the same order is a no-op, even if the rule built a new array
    // (Move before... the next card, or the next visible card past a hidden one).
    const shown = (list: WidgetId[]) => list.filter((w) => !isHidden(w));
    const before = shown(order);
    const after = shown(next);
    if (next === order || (before.length === after.length && before.every((w, i) => w === after[i]))) return;
    pendingFocus.current = { id, control };
    onCommit(next, id);
    redraw((n) => n + 1);
  }

  function remove(id: WidgetId) {
    pendingRemoveFocus.current = visible.indexOf(id);
    onRemove(id);
    redraw((n) => n + 1);
  }

  return (
    <ul className="dashboard-reorder-list" ref={listRef} aria-label="Card order" tabIndex={-1}>
      {visible.map((id) => {
        const title = labelOf(id);
        const canUp = moveByStep(order, id, -1, isHidden) !== order;
        const canDown = moveByStep(order, id, 1, isHidden) !== order;
        const canTop = moveToTop(order, id, isHidden) !== order;
        return (
          <li key={id} className="dashboard-reorder-row" data-reorder-id={id}>
            <span className="dashboard-reorder-title">{title}</span>
            <div className="dashboard-reorder-actions">
              <button type="button" className="modal-secondary" data-reorder-control="up" aria-label={`Move ${title} up`} disabled={!canUp} onClick={() => commit(moveByStep(order, id, -1, isHidden), id, "up")}>
                Up
              </button>
              <button type="button" className="modal-secondary" data-reorder-control="down" aria-label={`Move ${title} down`} disabled={!canDown} onClick={() => commit(moveByStep(order, id, 1, isHidden), id, "down")}>
                Down
              </button>
              <button type="button" className="modal-secondary" data-reorder-control="top" aria-label={`Move ${title} to top`} disabled={!canTop} onClick={() => commit(moveToTop(order, id, isHidden), id, "top")}>
                To top
              </button>
              <MenuSelect
                ariaLabel={`Move before… ${title}`}
                menuLabel={`Put ${title} before`}
                placeholder="Move before…"
                value=""
                options={visible.filter((other) => other !== id).map((other) => ({ value: other, label: labelOf(other) }))}
                onChange={(target) => commit(moveBefore(order, id, target as WidgetId), id, "menu")}
                triggerClassName="dashboard-reorder-menu"
                triggerAttrs={{ "data-reorder-control": "menu" }}
              />
              {detailControl?.(id)}
              <button type="button" className="modal-secondary" data-reorder-control="remove" aria-label={`Remove ${title}`} onClick={() => remove(id)}>
                Remove
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
