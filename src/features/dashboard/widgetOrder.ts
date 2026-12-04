import type { WidgetId } from "../../shared/lib/dashboardLayout";

type IsHidden = (id: WidgetId) => boolean;

// Pure reorder rules for the dashboard layout. A hidden card (Safe to spend while it is switched off) stays in the
// saved order but is never a neighbour, never the first visible slot and never counted in a position.

// Take `id` out and put it just before `targetId`. Returns the original array when there is nothing to do.
export function moveBefore(order: WidgetId[], id: WidgetId, targetId: WidgetId): WidgetId[] {
  if (id === targetId || !order.includes(id) || !order.includes(targetId)) return order;
  const next = order.filter((w) => w !== id);
  next.splice(next.indexOf(targetId), 0, id);
  return next;
}

// Live reorder while a card is held: take `id` out and put it in the visible slot `targetId` has now. Dragging down
// lands after the target, dragging up lands before it (moveBefore cannot move a card down onto its next
// neighbour). Hidden cards keep their own place in the array and are never a slot or a target. Returns the
// original array when there is nothing to do.
export function moveToSlotOf(order: WidgetId[], id: WidgetId, targetId: WidgetId, isHidden: IsHidden): WidgetId[] {
  if (id === targetId || isHidden(id) || isHidden(targetId)) return order;
  const visible = order.filter((w) => !isHidden(w));
  const slot = visible.indexOf(targetId);
  if (slot === -1 || !visible.includes(id)) return order;
  const reordered = visible.filter((w) => w !== id);
  reordered.splice(slot, 0, id);
  let next = 0;
  const result = order.map((w) => (isHidden(w) ? w : reordered[next++]));
  return result.every((w, i) => w === order[i]) ? order : result;
}

// Put `id` in front of the first visible card, leaving any hidden card where it is.
export function moveToTop(order: WidgetId[], id: WidgetId, isHidden: IsHidden): WidgetId[] {
  if (!order.includes(id)) return order;
  const first = order.find((w) => !isHidden(w));
  if (first === undefined || first === id) return order;
  return moveBefore(order, id, first);
}

// Swap `id` with the nearest visible card in direction `dir`. Returns the original array at either end.
export function moveByStep(order: WidgetId[], id: WidgetId, dir: -1 | 1, isHidden: IsHidden): WidgetId[] {
  const index = order.indexOf(id);
  if (index === -1) return order;
  for (let i = index + dir; i >= 0 && i < order.length; i += dir) {
    if (isHidden(order[i])) continue;
    const next = [...order];
    [next[index], next[i]] = [next[i], next[index]];
    return next;
  }
  return order;
}

// 1-based position among the visible cards, and how many are visible.
export function visiblePosition(order: WidgetId[], id: WidgetId, isHidden: IsHidden): { position: number; total: number } {
  const shown = order.filter((w) => !isHidden(w));
  return { position: shown.indexOf(id) + 1, total: shown.length };
}
