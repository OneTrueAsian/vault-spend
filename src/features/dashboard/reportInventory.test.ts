import { describe, expect, it } from "vitest";
import { WIDGET_CATALOG } from "../../shared/lib/dashboardLayout";
import { INVESTMENTS_TABS } from "../investments/InvestmentsView";
import { CASH_FLOW_TABS } from "../reports/CashFlowView";
import { REPORT_TABS } from "../reports/ReportsOverview";
import { REPORT_INVENTORY } from "./reportInventory";

const TAB_KEYS = [
  ...REPORT_TABS.map((t) => `reports:${t.id}`),
  ...CASH_FLOW_TABS.map((t) => `cashflow:${t.id}`),
  ...INVESTMENTS_TABS.map((t) => `investments:${t.id}`),
];

describe("report inventory (VS-117)", () => {
  it("has an entry for every report tab, and no entry for a tab that is gone", () => {
    expect(TAB_KEYS.filter((key) => !(key in REPORT_INVENTORY))).toEqual([]);
    expect(Object.keys(REPORT_INVENTORY).filter((key) => !TAB_KEYS.includes(key))).toEqual([]);
  });

  it("names only cards that exist", () => {
    const cards = Object.values(REPORT_INVENTORY).flatMap((entry) => ("card" in entry ? [entry.card] : []));
    expect(cards.length).toBeGreaterThan(0);
    expect(cards.filter((card) => !WIDGET_CATALOG.some((w) => w.id === card))).toEqual([]);
  });
});
