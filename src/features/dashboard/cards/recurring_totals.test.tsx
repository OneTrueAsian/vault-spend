// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentProps, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { formatAmount } from "../../../shared/lib/format";
import type { Recurring, RecurringTotals } from "../../../shared/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));

import { RecurringView } from "../../budgets/RecurringView";
import { recurringTotalsCard } from "./recurring_totals";
import type { CardContext } from "./types";
import type { CardDetail } from "../../../shared/lib/dashboardLayout";

const item = (id: number, merchant: string, amount: string, cadence = "monthly", status: Recurring["status"] = "keep"): Recurring => ({
  id, merchant, category: null, amount, cadence, anchor_date: "2026-10-01", next_date: "2099-11-01", account_id: null, account_name: null,
  member_id: null, member_name: null, status,
});
const TOTALS: RecurringTotals = { monthly_expense: "3321.00", annual_expense: "39852.00", monthly_income: "2450.00", annual_income: "29400.00" };
const ctx = (items?: Recurring[]): CardContext => ({
  accounts: [], assets: [], transactions: [], familyMembers: [], reportsPreset: "last_6", reportSnapshot: null, reportSnapshotLoading: false,
  comparisons: null, reportSnapshotFailed: false, comparisonsFailed: false, recurring: items && { items, totals: TOTALS },
  formatAmount: (a) => formatAmount(a), onOpenReport: vi.fn(),
});
const pageProps = (recurring: Recurring[], initialView?: "audit") => ({
  recurring, matches: [], totals: TOTALS, candidates: [], accounts: [], familyMembers: [], categoryIconMap: {}, layoutWidgets: [], initialView,
}) as unknown as ComponentProps<typeof RecurringView>;

describe("recurring_totals card (VS-121)", () => {
  let container: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });
  const show = async (node: ReactNode) => { await act(async () => { root.render(node); }); };
  const card = (items: Recurring[] | undefined, detail: CardDetail = "summary") => show(<div className="card">{recurringTotalsCard.render(ctx(items), detail)}</div>);

  const tiles = () => [...container.querySelectorAll(".stats .stat")].map((tile) => ({
    className: tile.className, parts: [...tile.children].map((part) => [part.className, part.textContent]),
  }));

  it("shows the Recurring page's two totals, a month with the year beneath and 'estimate' on income", async () => {
    const items = [item(1, "Rent", "-1600.00")];
    await show(<RecurringView {...pageProps(items)} />);
    const page = tiles();
    expect(page).toHaveLength(2);
    await card(items);
    expect(tiles()).toEqual(page);
    expect(container.textContent).toContain("Bills and income totals");
    expect(container.textContent).toContain("$3,321.00 a month$39,852.00 a year");
    expect(container.textContent).toContain("$29,400.00 a year · estimate");
  });

  it("says when there are no recurring items", async () => {
    for (const items of [undefined, []]) {
      await card(items);
      expect(container.textContent).toContain("No recurring items yet.");
      expect(container.querySelector(".stat")).toBeNull();
    }
  });

  it("opens the Recurring page", () => {
    expect(recurringTotalsCard.id).toBe("recurring_totals");
    expect(recurringTotalsCard.target(ctx())).toEqual({ page: "recurring" });
  });
});
