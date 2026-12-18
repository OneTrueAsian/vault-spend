// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentProps, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { formatAmount } from "../../../shared/lib/format";
import type { Recurring, RecurringTotals } from "../../../shared/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));

import { RecurringView } from "../../budgets/RecurringView";
import { billCalendarCard } from "./bill_calendar";
import type { CardContext } from "./types";

const item = (id: number, merchant: string, amount: string, anchor_date: string, cadence = "monthly", status: Recurring["status"] = "keep"): Recurring => ({
  id, merchant, category: null, amount, cadence, anchor_date, next_date: "2099-11-01", account_id: null, account_name: null,
  member_id: null, member_name: null, status,
});
const TOTALS: RecurringTotals = { monthly_expense: "3321.00", annual_expense: "39852.00", monthly_income: "2450.00", annual_income: "29400.00" };
const ctx = (items?: Recurring[]): CardContext => ({
  accounts: [], assets: [], transactions: [], familyMembers: [], reportsPreset: "last_6", reportSnapshot: null, reportSnapshotLoading: false,
  comparisons: null, reportSnapshotFailed: false, comparisonsFailed: false, recurring: items && { items, totals: TOTALS },
  formatAmount: (a) => formatAmount(a), onOpenReport: vi.fn(),
});

// Today is Monday 16 November 2026. A weekly item, a month-end anchor, income, a cancelled bill, and bills today and two days on.
const ITEMS: Recurring[] = [
  item(1, "Vegetable box", "-30.00", "2026-11-02", "weekly"),
  item(2, "Rent", "-1600.00", "2026-01-31"),
  item(3, "Paycheck", "2450.00", "2026-11-13", "biweekly"),
  item(4, "Old gym", "-500.00", "2026-10-03", "monthly", "canceled"),
  item(5, "Phone", "-45.00", "2026-11-16"),
  item(6, "Streaming", "-12.00", "2026-11-18"),
];

describe("bill_calendar card (VS-121)", () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 16, 12));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
  });
  const show = async (node: ReactNode) => { await act(async () => { root.render(node); }); };
  const card = (items: Recurring[] | undefined) => show(<div className="card">{billCalendarCard.render(ctx(items), "summary")}</div>);
  const grid = () => [...container.querySelector(".cal-grid")!.children].map((cell) => ({
    className: cell.className,
    day: cell.querySelector(".cal-day-num")?.textContent ?? cell.textContent,
    items: [...cell.querySelectorAll(".cal-item")].map((entry) =>
      [entry.className, entry.querySelector(".cal-item-merchant")!.textContent, entry.querySelector(".cal-item-amount")!.textContent]),
  }));

  it("shows the page's month: the same cells, days and items, styled the same way", async () => {
    await show(<RecurringView {...({
      recurring: ITEMS, matches: [], totals: TOTALS, candidates: [], accounts: [], familyMembers: [], categoryIconMap: {}, layoutWidgets: [], initialView: "calendar",
    }) as unknown as ComponentProps<typeof RecurringView>} />);
    const page = grid();
    const month = container.querySelector(".month-label")!.textContent;
    await card(ITEMS);
    expect(grid()).toEqual(page);
    expect(month).toBe("November 2026");
    expect(container.textContent).toContain("Bill calendar");
    expect(container.textContent).toContain(month!);
    expect(container.querySelector("button")).toBeNull();

    const day = (n: string) => grid().find((c) => c.day === n)!;
    expect(day("16").className).toBe("cal-day cal-day-today");
    expect(day("16").items).toEqual([
      ["cal-item cal-item-due-soon", "Vegetable box", "-$30"],
      ["cal-item cal-item-due-soon", "Phone", "-$45"],
    ]);
    expect(day("30").items.map((i) => i[1])).toEqual(["Vegetable box", "Rent"]);
    expect(day("13").items).toEqual([["cal-item", "Paycheck", "$2.5k"]]);
    expect(day("3").items.map((i) => i[1])).toEqual(["Old gym"]);
  });

  it("puts no amount in a title or label", async () => {
    await card(ITEMS);
    for (const el of container.querySelectorAll("*")) {
      expect(el.getAttribute("title")).toBeNull();
      expect(el.getAttribute("aria-label") ?? "").not.toContain("$");
    }
  });

  it("lets the grid be scrolled sideways from the keyboard", async () => {
    await card(ITEMS);
    const frame = container.querySelector<HTMLElement>(".report-card-scroll")!;
    expect(frame.tabIndex).toBe(0);
    expect(frame.getAttribute("aria-label")).toBe("Bill calendar");
    expect(frame.querySelector(":scope > .cal-grid")).not.toBeNull();
  });

  it("says when there are no recurring items", async () => {
    for (const items of [undefined, []]) {
      await card(items);
      expect(container.textContent).toContain("No recurring items yet.");
      expect(container.querySelector(".cal-grid")).toBeNull();
    }
  });

  it("opens the Recurring page on the Calendar view", () => {
    expect(billCalendarCard.id).toBe("bill_calendar");
    expect(billCalendarCard.target(ctx())).toEqual({ page: "recurring", tab: "calendar" });
  });
});
