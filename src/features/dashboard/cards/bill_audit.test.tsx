// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentProps, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { formatAmount } from "../../../shared/lib/format";
import type { Recurring, RecurringTotals } from "../../../shared/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));

import { RecurringView } from "../../budgets/RecurringView";
import { billAuditCard } from "./bill_audit";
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

// Weekly, every-2-weeks and yearly bills, plus a cancelled bill and income, which only the page lists.
const ITEMS: Recurring[] = [
  item(1, "Paycheck", "2450.00"),
  item(2, "Rent", "-1600.00"),
  item(3, "Cleaner", "-60.00", "biweekly"),
  item(4, "Vegetable box", "-30.00", "weekly"),
  item(5, "Car insurance", "-1200.00", "annual", "reviewing"),
  item(6, "Old gym", "-500.00", "monthly", "canceled"),
  item(7, "Phone", "-45.00"),
  item(8, "Streaming", "-12.00"),
];
const LEFT_OUT = ["Paycheck", "Old gym"];

describe("bill_audit card (VS-121)", () => {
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
  const card = (items: Recurring[] | undefined, detail: CardDetail = "summary") => show(<div className="card">{billAuditCard.render(ctx(items), detail)}</div>);

  const pageRows = () => [...container.querySelectorAll("table.ledger tbody tr")].map((row) => {
    const cells = row.querySelectorAll("td");
    return [cells[0].textContent, cells[1].textContent, cells[2].textContent];
  });
  const cardRows = () => [...container.querySelectorAll("[data-bill-cost]")].map((row) =>
    [".account-name-cell", ".account-col", ".suggested-amt"].map((part) => row.querySelector(part)!.textContent));

  it("lists the page's Audit rows for bills that are not cancelled, in the same order with the same costs", async () => {
    await show(<RecurringView {...pageProps(ITEMS, "audit")} />);
    const page = pageRows();
    expect(page.map((row) => row[0])).toEqual(expect.arrayContaining(LEFT_OUT));
    await card(ITEMS, "full");
    expect(cardRows()).toEqual(page.filter((row) => !LEFT_OUT.includes(row[0]!)));
    expect(cardRows()).toContainEqual(["Cleaner", "Every 2 weeks", "$130.00"]);
    expect(cardRows()).toContainEqual(["Vegetable box", "Weekly", "$130.00"]);
    expect(cardRows()).toContainEqual(["Car insurance", "Yearly", "$100.00"]);
    expect(container.textContent).toContain("Bill costs");
    expect(container.querySelector("[data-bill-more]")).toBeNull();
  });

  it("shows the 5 highest monthly costs in Summary and says how many more there are", async () => {
    await card(ITEMS, "full");
    const all = cardRows();
    expect(all).toHaveLength(6);
    await card(ITEMS);
    expect(cardRows()).toEqual(all.slice(0, 5));
    expect(container.querySelector("[data-bill-more]")!.textContent).toBe("1 more");
  });

  it("breaks a long name with no spaces rather than letting it run into the amount", async () => {
    await card([item(1, "Supercalifragilisticexpialidocious-subscription", "-12.00")]);
    expect(container.querySelector<HTMLElement>("[data-bill-cost] .account-name-cell")!.style.overflowWrap).toBe("anywhere");
  });

  it("says when there are no recurring items, or no bills among them", async () => {
    for (const items of [undefined, []]) {
      await card(items);
      expect(container.textContent).toContain("No recurring items yet.");
    }
    await card([ITEMS[0], ITEMS[5]]);
    expect(container.textContent).toContain("No bills yet.");
    expect(cardRows()).toEqual([]);
  });

  it("opens the Recurring page on the Audit view", () => {
    expect(billAuditCard.id).toBe("bill_audit");
    expect(billAuditCard.target(ctx())).toEqual({ page: "recurring", tab: "audit" });
  });
});
