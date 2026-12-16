import { describe, expect, it } from "vitest";
import { incomeVsExpenses, yearOverYearGroups, topCategorySlices, lastSixMonths, sixMonthRows } from "./cashFlowFigures";
import type { ReportSnapshot } from "../../shared/native/financialContracts";
import { CATEGORY_COLORS } from "../../shared/ui/categoryPalette";
import type { CashFlow, MonthTotal } from "../../shared/lib/types";

const month = (label: string, income: string, expense: string): MonthTotal => ({ year: 2026, month: 1, month_label: label, income, expense });
const flow = (months: MonthTotal[], total_income: string, total_expense: string): CashFlow =>
  ({ months, top_categories: [], top_merchants: [], total_income, total_expense });

describe("topCategorySlices (VS-119)", () => {
  const amounts = (...rows: [string, string][]) => rows.map(([category, amount]) => ({ category, amount }));

  it("compares each shown category with the prior month, and totals only the shown ones", () => {
    const { slices, total } = topCategorySlices(
      amounts(["Rent", "150.00"], ["Food", "50.00"], ["Fun", "10.00"], ["Fuel", "5.00"], ["Refunds", "0.00"]),
      amounts(["Rent", "100.00"], ["Food", "100.00"], ["Fun", "10.00"], ["Elsewhere", "999.00"]),
    );
    expect(total).toBe(215);
    expect(slices.map((s) => [s.label, s.value, s.trend?.text ?? null, s.trend?.className ?? null])).toEqual([
      ["Rent", 150, "▲ 50%", "category-trend category-trend-up"],
      ["Food", 50, "▼ 50%", "category-trend category-trend-down"],
      ["Fun", 10, "– 0%", "category-trend"],
      ["Fuel", 5, "New", "category-trend category-trend-new"],
      ["Refunds", 0, null, null],
    ]);
  });

  it("colors the slices in order, wrapping round the palette", () => {
    const { slices } = topCategorySlices(amounts(...Array.from({ length: CATEGORY_COLORS.length + 1 }, (_, i): [string, string] => [`C${i}`, "1"])), []);
    expect(slices.map((s) => s.color)).toEqual([...CATEGORY_COLORS, CATEGORY_COLORS[0]]);
  });
});

describe("Cash Flow page figures (VS-119)", () => {
  it("works out net, savings rate and one Income and Expenses pair per month", () => {
    const out = incomeVsExpenses(flow([month("Sep", "1000", "400"), month("Oct", "0", "100")], "1000", "500"));
    expect(out).toMatchObject({ net: 500, savingsRate: 50, hasActivity: true });
    expect(out.barData).toEqual([
      { label: "Sep", values: [{ value: 1000, color: "var(--positive)", name: "Income" }, { value: 400, color: "var(--negative)", name: "Expenses" }] },
      { label: "Oct", values: [{ value: 0, color: "var(--positive)", name: "Income" }, { value: 100, color: "var(--negative)", name: "Expenses" }] },
    ]);
  });

  it("gives a savings rate of 0 with no income, and no activity when every month is zero", () => {
    expect(incomeVsExpenses(flow([month("Oct", "0", "100")], "0", "100"))).toMatchObject({ net: -100, savingsRate: 0, hasActivity: true });
    expect(incomeVsExpenses(flow([month("Oct", "0", "0")], "0", "0")).hasActivity).toBe(false);
    expect(incomeVsExpenses(flow([], "0", "0")).hasActivity).toBe(false);
  });

  it("pairs each month's net with last year's, using 0 where last year has no month", () => {
    const out = yearOverYearGroups({ current: [month("Sep", "1000", "1250"), month("Oct", "300", "100")], prior_year: [month("Sep", "900", "100")] });
    expect(out.hasActivity).toBe(true);
    expect(out.barData).toEqual([
      { label: "Sep", values: [{ value: -250, color: "var(--positive)", name: "This year" }, { value: 800, color: "var(--accent)", name: "Last year" }] },
      { label: "Oct", values: [{ value: 200, color: "var(--positive)", name: "This year" }, { value: 0, color: "var(--accent)", name: "Last year" }] },
    ]);
  });

  it("has no groups before the read, and no activity when every net is zero", () => {
    expect(yearOverYearGroups(null)).toEqual({ barData: [], hasActivity: false });
    expect(yearOverYearGroups({ current: [month("Sep", "5", "5")], prior_year: [] }).hasActivity).toBe(false);
  });
});

describe("six months (VS-119)", () => {
  it("covers the six calendar months ending with today's, across a year end", () => {
    expect(lastSixMonths(new Date(2027, 1, 3))).toEqual({ from: { year: 2026, month: 9 }, to: { year: 2027, month: 2 }, key: "2026-09..2027-02" });
  });

  it("makes a row per month, stacked largest category first over all months, with a tick only for money in", () => {
    const snapshot = {
      cells: [{ month: "2026-01", category: "Fuel", amount: "40" }, { month: "2026-01", category: "Rent", amount: "900" }],
      flow: flow([month("Jan", "1000", "940"), month("Feb", "0", "0")], "1000", "940"),
    } as unknown as ReportSnapshot;
    expect(sixMonthRows(snapshot)).toEqual([
      { label: "Jan", segments: [{ category: "Rent", amount: 900 }, { category: "Fuel", amount: 40 }], tick: 1000 },
      { label: "Jan", segments: [{ category: "Rent", amount: 900 }, { category: "Fuel", amount: 40 }], tick: undefined },
    ]);
  });
});
