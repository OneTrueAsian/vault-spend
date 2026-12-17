// @vitest-environment jsdom
// VS-121: the current-month read behind the Household Dashboard cards.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WidgetId } from "../shared/lib/dashboardLayout";
import { useHouseholdMonth } from "./householdCardsData";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Pending = { year: number; month: number; resolve: (value: unknown) => void; reject: (error: unknown) => void };
const native = vi.hoisted(() => ({ calls: [] as unknown[], dispose: vi.fn() }));
vi.mock("../shared/native/financialReads", () => ({
  createFinancialClient: () => ({
    budget: (year: number, month: number) => new Promise((resolve, reject) => native.calls.push({ year, month, resolve, reject })),
    dispose: native.dispose,
  }),
}));
const calls = native.calls as Pending[];
beforeEach(() => {
  calls.length = 0;
  native.dispose.mockClear();
});

const november = new Date(2026, 10, 30, 23, 59);
const december = new Date(2026, 11, 1, 0, 1);
type Props = { cardsReady?: boolean; widgets?: WidgetId[]; revision?: string; now?: Date };

function mount() {
  let result!: ReturnType<typeof useHouseholdMonth>;
  function Probe({ cardsReady = true, widgets = ["household_budget"], revision = "1", now = december }: Props) {
    result = useHouseholdMonth(cardsReady, widgets, revision, now);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  return {
    show: (props: Props = {}) => act(async () => root.render(<Probe {...props} />)),
    unmount: () => act(() => root.unmount()),
    result: () => result,
  };
}
const row = (actual: string) => [{ category: "Food", budget_group: "needs", budgeted: "100", member_id: 1, member_name: "Alex", actual }];
const answer = (call: Pending, actual: string) => act(async () => call.resolve({ year: call.year, month: call.month, members: row(actual) }));
const fail = (call: Pending) => act(async () => call.reject({ code: "internal_error", message: "no" }));
const asked = () => calls.map((c) => [c.year, c.month]);

describe("useHouseholdMonth", () => {
  it("reads nothing unless the card is on the showing Dashboard, but still names the month", async () => {
    const t = mount();
    await t.show({ widgets: ["household_spending", "month_budget"] });
    await t.show({ cardsReady: false });
    expect(calls).toEqual([]);
    expect(t.result()).toEqual({ monthLabel: "December 2026", year: 2026, month: 12, memberActuals: null, failed: false });
  });

  it("reads today's month, and again on a revision change or a return to the Dashboard", async () => {
    const t = mount();
    await t.show();
    expect(asked()).toEqual([[2026, 12]]);
    await answer(calls[0], "5");
    expect(t.result().memberActuals).toEqual(row("5"));
    await t.show({ now: new Date(2026, 11, 2) });
    expect(calls).toHaveLength(1);
    await t.show({ revision: "2" });
    expect(calls).toHaveLength(2);
    // The same month's figures stay up while they are read again.
    expect(t.result().memberActuals).toEqual(row("5"));
    await t.show({ cardsReady: false, revision: "2" });
    expect(t.result().memberActuals).toBeNull();
    await t.show({ revision: "2" });
    expect(calls).toHaveLength(3);
  });

  it("never gives last month's figures after the month changes", async () => {
    const t = mount();
    await t.show({ now: november });
    await answer(calls[0], "11");
    await t.show({ now: december });
    expect(t.result()).toMatchObject({ monthLabel: "December 2026", month: 12, memberActuals: null });
    expect(asked()).toEqual([[2026, 11], [2026, 12]]);
  });

  it.each([
    ["before", [0, 1]],
    ["after", [1, 0]],
  ])("drops another month's reply that arrives %s this month's", async (_, order) => {
    const t = mount();
    await t.show({ now: november });
    await t.show({ now: december });
    for (const i of order) {
      await answer(calls[i], i === 0 ? "11" : "12");
      expect(t.result().memberActuals).not.toEqual(row("11"));
    }
    expect(t.result().memberActuals).toEqual(row("12"));
  });

  it("drops a reply that was still coming when the profile was switched", async () => {
    // A profile switch remounts App under a new key, so the old reader is unmounted and a new one mounted.
    const old = mount();
    await old.show();
    old.unmount();
    expect(native.dispose).toHaveBeenCalledTimes(1);
    const next = mount();
    await next.show();
    await answer(calls[0], "other profile");
    expect(next.result().memberActuals).toBeNull();
    await answer(calls[1], "7");
    expect(next.result().memberActuals).toEqual(row("7"));
  });

  it("flags a failed read for this month only, and clears the flag on a later success", async () => {
    const t = mount();
    await t.show({ now: november });
    await fail(calls[0]);
    expect(t.result()).toMatchObject({ memberActuals: null, failed: true });
    await t.show({ now: december });
    expect(t.result().failed).toBe(false);
    await fail(calls[1]);
    expect(t.result().failed).toBe(true);
    await t.show({ revision: "2" });
    await answer(calls[2], "3");
    expect(t.result()).toMatchObject({ memberActuals: row("3"), failed: false });
  });
});
