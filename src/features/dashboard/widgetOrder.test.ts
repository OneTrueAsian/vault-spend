import { describe, expect, it } from "vitest";
import { moveBefore, moveByStep, moveToSlotOf, moveToTop, visiblePosition } from "./widgetOrder";
import type { WidgetId } from "../../shared/lib/dashboardLayout";

const w = (...ids: string[]) => ids as WidgetId[];
const hidden = (id: WidgetId) => id === "safe_to_spend";
const none = () => false;

describe("moveBefore", () => {
  it("removes the card and inserts it before the target", () => {
    expect(moveBefore(w("a", "b", "c"), "c" as WidgetId, "a" as WidgetId)).toEqual(w("c", "a", "b"));
    expect(moveBefore(w("a", "b", "c"), "a" as WidgetId, "c" as WidgetId)).toEqual(w("b", "a", "c"));
  });
  it("returns the same array when the ids match or one is missing", () => {
    const order = w("a", "b", "c");
    expect(moveBefore(order, "b" as WidgetId, "b" as WidgetId)).toBe(order);
    expect(moveBefore(order, "x" as WidgetId, "a" as WidgetId)).toBe(order);
    expect(moveBefore(order, "a" as WidgetId, "x" as WidgetId)).toBe(order);
  });
  it("does not mutate its input", () => {
    const order = w("a", "b", "c");
    moveBefore(order, "c" as WidgetId, "a" as WidgetId);
    expect(order).toEqual(w("a", "b", "c"));
  });
});

describe("moveByStep", () => {
  it("swaps with the nearest visible neighbour and leaves the hidden card in its slot", () => {
    expect(moveByStep(w("a", "safe_to_spend", "b"), "a" as WidgetId, 1, hidden)).toEqual(w("b", "safe_to_spend", "a"));
    expect(moveByStep(w("a", "safe_to_spend", "b"), "b" as WidgetId, -1, hidden)).toEqual(w("b", "safe_to_spend", "a"));
  });
  it("swaps adjacent cards when nothing is hidden", () => {
    expect(moveByStep(w("a", "b", "c"), "b" as WidgetId, 1, none)).toEqual(w("a", "c", "b"));
  });
  it("is a no-op at the ends, including when only a hidden card lies beyond", () => {
    const order = w("a", "b", "safe_to_spend");
    expect(moveByStep(order, "b" as WidgetId, 1, hidden)).toBe(order);
    expect(moveByStep(order, "a" as WidgetId, -1, hidden)).toBe(order);
  });
  it("is a no-op in both directions for a lone visible card with hidden cards around it", () => {
    const order = w("safe_to_spend", "a");
    expect(moveByStep(order, "a" as WidgetId, -1, hidden)).toBe(order);
    expect(moveByStep(order, "a" as WidgetId, 1, hidden)).toBe(order);
  });
  it("returns the same array for an unknown id", () => {
    const order = w("a", "b");
    expect(moveByStep(order, "x" as WidgetId, 1, none)).toBe(order);
  });
});

describe("moveToTop", () => {
  it("moves the card to the first visible slot and keeps a hidden first card in place", () => {
    expect(moveToTop(w("safe_to_spend", "a", "b"), "b" as WidgetId, hidden)).toEqual(w("safe_to_spend", "b", "a"));
  });
  it("moves to index 0 when nothing is hidden", () => {
    expect(moveToTop(w("a", "b", "c"), "c" as WidgetId, none)).toEqual(w("c", "a", "b"));
  });
  it("returns the same array when the card is already the first visible one or unknown", () => {
    const order = w("safe_to_spend", "a", "b");
    expect(moveToTop(order, "a" as WidgetId, hidden)).toBe(order);
    expect(moveToTop(order, "x" as WidgetId, hidden)).toBe(order);
  });
  it("returns the same array for a lone visible card with a hidden card before it", () => {
    const order = w("safe_to_spend", "a");
    expect(moveToTop(order, "a" as WidgetId, hidden)).toBe(order);
  });
});

describe("visiblePosition", () => {
  it("counts visible cards only, 1-based", () => {
    expect(visiblePosition(w("a", "safe_to_spend", "b"), "b" as WidgetId, hidden)).toEqual({ position: 2, total: 2 });
    expect(visiblePosition(w("a", "safe_to_spend", "b"), "a" as WidgetId, none)).toEqual({ position: 1, total: 3 });
  });
  it("reports position 0 with the visible total for an id missing from the order", () => {
    expect(visiblePosition(w("a", "safe_to_spend", "b"), "x" as WidgetId, hidden)).toEqual({ position: 0, total: 2 });
  });
});

describe("moveToSlotOf", () => {
  it("lands after the target when dragging down and before it when dragging up", () => {
    expect(moveToSlotOf(w("a", "b", "c", "d"), "a" as WidgetId, "c" as WidgetId, none)).toEqual(w("b", "c", "a", "d"));
    expect(moveToSlotOf(w("a", "b", "c", "d"), "d" as WidgetId, "b" as WidgetId, none)).toEqual(w("a", "d", "b", "c"));
  });
  it("moves a card down onto its next neighbour, which moveBefore cannot", () => {
    expect(moveToSlotOf(w("a", "b", "c"), "a" as WidgetId, "b" as WidgetId, none)).toEqual(w("b", "a", "c"));
    expect(moveBefore(w("a", "b", "c"), "a" as WidgetId, "b" as WidgetId)).toEqual(w("a", "b", "c"));
  });
  it("keeps a hidden card in its own slot and counts only visible slots", () => {
    expect(moveToSlotOf(w("a", "safe_to_spend", "b", "c"), "a" as WidgetId, "c" as WidgetId, hidden)).toEqual(w("b", "safe_to_spend", "c", "a"));
    expect(moveToSlotOf(w("a", "b", "safe_to_spend", "c"), "c" as WidgetId, "a" as WidgetId, hidden)).toEqual(w("c", "a", "safe_to_spend", "b"));
  });
  it("returns the same array for no-ops: same card, unknown card, or a hidden card as the card or the target", () => {
    const order = w("a", "safe_to_spend", "b");
    expect(moveToSlotOf(order, "a" as WidgetId, "a" as WidgetId, hidden)).toBe(order);
    expect(moveToSlotOf(order, "x" as WidgetId, "a" as WidgetId, hidden)).toBe(order);
    expect(moveToSlotOf(order, "a" as WidgetId, "x" as WidgetId, hidden)).toBe(order);
    expect(moveToSlotOf(order, "safe_to_spend" as WidgetId, "a" as WidgetId, hidden)).toBe(order);
    expect(moveToSlotOf(order, "a" as WidgetId, "safe_to_spend" as WidgetId, hidden)).toBe(order);
  });
  it("does not mutate its input", () => {
    const order = w("a", "b", "c");
    moveToSlotOf(order, "a" as WidgetId, "c" as WidgetId, none);
    expect(order).toEqual(w("a", "b", "c"));
  });
});
