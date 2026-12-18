import { describe, expect, it } from "vitest";
import { dailySpendSummary, heatmapRange } from "./dailySpend";

describe("heatmapRange (VS-118)", () => {
  it("runs from the first day of the first month to the end of the last, stopping at today", () => {
    expect(heatmapRange({ year: 2026, month: 6 }, { year: 2026, month: 11 }, "2026-11-16")).toEqual({ from: "2026-06-01", to: "2026-11-16" });
  });
  it("keeps the end of a finished month when today is later", () => {
    expect(heatmapRange({ year: 2026, month: 10 }, { year: 2026, month: 10 }, "2026-11-16")).toEqual({ from: "2026-10-01", to: "2026-10-31" });
  });
});

describe("dailySpendSummary (VS-118)", () => {
  const day = (date: string, amount: number) => ({ date, amount });
  it("totals the range, finds the busiest day and counts the days with spending", () => {
    const s = dailySpendSummary([day("2026-11-02", 1200), day("2026-11-05", 300), day("2026-11-06", 0)], "2026-11-01", "2026-11-16");
    expect(s).toEqual({ total: 1500, days: 2, busiest: { date: "2026-11-02", amount: 1200 } });
  });
  it("is empty when nothing was spent", () => {
    expect(dailySpendSummary([day("2026-11-06", 0)], "2026-11-01", "2026-11-16")).toEqual({ total: 0, days: 0, busiest: null });
    expect(dailySpendSummary([], "2026-11-01", "2026-11-16")).toEqual({ total: 0, days: 0, busiest: null });
  });
  it("handles a single day", () => {
    expect(dailySpendSummary([day("2026-11-03", 42.5)], "2026-11-01", "2026-11-16")).toEqual({ total: 42.5, days: 1, busiest: { date: "2026-11-03", amount: 42.5 } });
  });
  it("picks the earliest day when two days tie, whatever order they arrive in", () => {
    const s = dailySpendSummary([day("2026-11-09", 100), day("2026-11-04", 100)], "2026-11-01", "2026-11-16");
    expect(s.busiest).toEqual({ date: "2026-11-04", amount: 100 });
  });
  it("ignores days outside the range, such as those after today", () => {
    const s = dailySpendSummary([day("2026-10-31", 50), day("2026-11-16", 10), day("2026-11-20", 999)], "2026-11-01", "2026-11-16");
    expect(s).toEqual({ total: 10, days: 1, busiest: { date: "2026-11-16", amount: 10 } });
  });
});
