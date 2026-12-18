// @vitest-environment jsdom
// VS-46: Add widget › Pin a specific item can also pin a watch on a category, a tag, a store (typed, matched like the
// Transactions search box) or a saved filter.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { AddWidgetDialog } from "./AddWidgetDialog";
import type { SavedTransactionFilter } from "../../shared/native/appTypes";
import { WIDGET_CATALOG, type WidgetId } from "../../shared/lib/dashboardLayout";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
});

const saved = (name: string): SavedTransactionFilter => ({
  name, searchText: "", filterCategory: "all", filterAccountIds: "all", filterMemberIds: "all", filterFrom: "", filterTo: "", filterTag: "all",
});

function show(currentWidgets: WidgetId[] = []) {
  const onAdd = vi.fn();
  act(() => root.render(
    <AddWidgetDialog currentWidgets={currentWidgets} accounts={[]} buckets={[]} holdings={[]} safeToSpendEnabled={false}
      categories={["Coffee", "Groceries"]} tags={["treat"]} savedFilters={[saved("Weekend")]} onAdd={onAdd} onCancel={vi.fn()} />,
  ));
  return onAdd;
}
const row = (label: string) => [...document.querySelectorAll<HTMLElement>(".category-manage-row")].find((r) => r.querySelector(".category-manage-name")?.textContent === label)!;
const addButton = (r: HTMLElement) => [...r.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Add")!;
function choose(r: HTMLElement, option: string) {
  act(() => r.querySelector<HTMLButtonElement>(".menu-select-toggle")!.click());
  const item = [...document.querySelectorAll<HTMLButtonElement>("[role='menuitemradio']")].find((b) => b.textContent?.includes(option));
  expect(item, `option ${option}`).toBeDefined();
  act(() => item!.click());
}
const options = (r: HTMLElement) => {
  act(() => r.querySelector<HTMLButtonElement>(".menu-select-toggle")!.click());
  const found = [...document.querySelectorAll("[role='menuitemradio']")].map((b) => b.textContent);
  act(() => r.querySelector<HTMLButtonElement>(".menu-select-toggle")!.click());
  return found;
};

describe("Add widget › watch rows (VS-46)", () => {
  it("pins a category, a tag and a saved filter as watch tiles", () => {
    const onAdd = show();
    choose(row("Category"), "Coffee");
    act(() => addButton(row("Category")).click());
    choose(row("Tag"), "treat");
    act(() => addButton(row("Tag")).click());
    choose(row("Saved filter"), "Weekend");
    act(() => addButton(row("Saved filter")).click());
    expect(onAdd.mock.calls.map((c) => c[0])).toEqual(["watch:category:Coffee", "watch:tag:treat", "watch:filter:Weekend"]);
  });

  it("leaves out what is already watched", () => {
    show(["watch:category:Coffee"]);
    expect(options(row("Category"))).toEqual(["Groceries"]);
  });

  it("pins a store from a typed name, trimmed, and says what Add is waiting for once the box is used", () => {
    const onAdd = show();
    const r = row("Store");
    const box = r.querySelector<HTMLInputElement>("input")!;
    expect(addButton(r).disabled).toBe(true);
    expect(r.querySelector("[data-watch-store-missing]")).toBeNull();
    act(() => box.focus());
    expect(r.querySelector("[data-watch-store-missing]")?.textContent).toBe("Type a store name, as it appears in your transactions.");
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(box, "  Amazon ");
      box.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(addButton(r).disabled).toBe(false);
    act(() => addButton(r).click());
    expect(onAdd).toHaveBeenCalledWith("watch:store:Amazon");
    expect(box.value).toBe("");
  });
});

const headings = () => [...document.querySelectorAll(".widget-group-title")].map((p) => p.textContent);
const namesUnder = (title: string) => {
  const heading = [...document.querySelectorAll(".widget-group-title")].find((p) => p.textContent === title)!;
  return [...heading.parentElement!.querySelectorAll(".category-manage-name")].map((n) => n.textContent);
};
const searchBox = () => document.querySelector<HTMLInputElement>('input[type="search"]')!;
function search(text: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(searchBox(), text);
    searchBox().dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const CASH_FLOW_NAMES = [
  "Six months at a glance",
  "Cash forecast",
  "Income vs. expenses",
  "This year vs. last year",
  "Top categories",
  "Top merchants",
  "Debt payoff planner",
];

describe("Add widget › grouped by where the report lives, with search (VS-117)", () => {
  it("groups the catalog by source, in sidebar order, then Pin a specific item", () => {
    show();
    expect(headings()).toEqual(["Dashboard", "Accounts", "Transactions", "Recurring", "Budget", "Goals", "Cash Flow", "Investments", "Household", "Reports", "Pin a specific item"]);
    // Safe to spend is off in this render, so it is left out.
    expect(namesUnder("Dashboard")).toEqual(["Net Worth", "Cash", "Debt", "Investments", "Runway", "To do", "Insights", "Net worth trend", "Spending so far"]);
    expect(namesUnder("Transactions")).toEqual(["Recent transactions"]);
    expect(namesUnder("Accounts")).toEqual(["What you own and owe", "Property and valuables"]);
    expect(namesUnder("Recurring")).toEqual(["Upcoming bills", "Bills and income totals", "Bill calendar", "Bill costs"]);
    expect(namesUnder("Budget")).toEqual(["This month's budget", "Spending against the plan"]);
    expect(namesUnder("Household")).toEqual(["Spending by person, this month", "Budget by person"]);
    expect(namesUnder("Goals")).toEqual(["Savings goals"]);
    expect(namesUnder("Cash Flow")).toEqual(CASH_FLOW_NAMES);
    expect(namesUnder("Investments")).toEqual([
      "Portfolio summary",
      "Portfolio value over time",
      "Holdings",
      "Allocation",
      "Target allocation",
      "Goal projection",
      "Accumulation & projection",
    ]);
    expect(namesUnder("Reports")).toEqual([
      "Net worth by person",
      "Income, spending and savings rate",
      "Where income went",
      "Categories by month",
      "Daily spending",
      "Spending by person, over a period",
      "Spending by tag",
      "Savings rate",
      "Year by year",
      "Compare your income",
      "Compare your spending",
      "Compare your savings",
      "Compare your investments",
      "Compare your debt",
    ]);
  });

  it("keeps the Added state on a card that is already on the Dashboard", () => {
    show(["allocation"]);
    const button = row("Allocation").querySelector("button")!;
    expect([button.textContent, button.disabled]).toEqual(["Added", true]);
  });

  it("searches by card name, ignoring case and outer spaces", () => {
    const onAdd = show();
    expect(searchBox().closest("label")?.textContent).toBe("Search widgets");
    search("  MERCH ");
    expect(headings()).toEqual(["Cash Flow", "Pin a specific item"]);
    expect(namesUnder("Cash Flow")).toEqual(["Top merchants"]);
    act(() => addButton(row("Top merchants")).click());
    expect(onAdd).toHaveBeenCalledWith("top_merchants");
  });

  it("searches by source, showing that group", () => {
    show();
    search("cash flow");
    expect(headings()).toEqual(["Cash Flow", "Pin a specific item"]);
    expect(namesUnder("Cash Flow")).toEqual(CASH_FLOW_NAMES);
  });

  it("says when nothing matches, and leaves Pin a specific item alone", () => {
    show();
    expect(document.body.textContent).not.toContain("No widgets match.");
    search("zzz");
    expect(document.body.textContent).toContain("No widgets match.");
    expect(headings()).toEqual(["Pin a specific item"]);
    expect(row("Category")).toBeDefined();
  });

  it("does not bring back Safe to spend through search while it is turned off", () => {
    show();
    search("safe to spend");
    expect(document.body.textContent).toContain("No widgets match.");
  });

  it("lists every card a Pin to Dashboard button can pin", () => {
    const src = join(process.cwd(), "src");
    const pinned = (readdirSync(src, { recursive: true }) as string[])
      .filter((file) => file.endsWith(".tsx") && !file.endsWith(".test.tsx"))
      .flatMap((file) => [...readFileSync(join(src, file), "utf8").matchAll(/(?:<PinToDashboardButton\s+widgetId=|\bpinRow\()"([^"]+)"/g)].map((m) => m[1]));
    expect(pinned.length).toBeGreaterThan(0);
    const catalog = new Map<string, string>(WIDGET_CATALOG.map((w) => [w.id, w.source]));
    expect(pinned.filter((id) => !catalog.has(id))).toEqual([]);
    expect(Object.fromEntries(pinned.map((id) => [id, catalog.get(id)]))).toEqual({
      top_merchants: "Cash Flow", debt_payoff: "Cash Flow", allocation: "Investments", net_worth_by_member: "Reports",
      budget_plan: "Budget", month_budget: "Budget",
      recurring_totals: "Recurring", upcoming_bills: "Recurring", bill_audit: "Recurring", bill_calendar: "Recurring",
      goals_overview: "Goals",
      own_and_owe: "Accounts", property_valuables: "Accounts",
      recent_transactions: "Transactions",
      household_spending: "Household", household_budget: "Household",
    });
  });
});
