import { describe, expect, it } from "vitest";
import { inProgressNote, summaryFigures } from "./summaryFigures";

describe("summaryFigures", () => {
  it("works out income minus spending and the savings rate", () => {
    expect(summaryFigures({ total_income: "3000.00", total_expense: "1200.00" })).toEqual({ income: 3000, spending: 1200, net: 1800, savingsRate: 60 });
  });

  it("gives no savings rate when there is no income", () => {
    expect(summaryFigures({ total_income: "0.00", total_expense: "250.00" })).toEqual({ income: 0, spending: 250, net: -250, savingsRate: null });
  });

  it("keeps a negative result when spending is more than income", () => {
    expect(summaryFigures({ total_income: "1000.00", total_expense: "1500.00" })).toEqual({ income: 1000, spending: 1500, net: -500, savingsRate: -50 });
  });
});

describe("inProgressNote", () => {
  const today = new Date(2026, 10, 16);

  it("says the current month is still in progress when the range ends in it", () => {
    expect(inProgressNote("2026-11-30", today)).toBe("November is still in progress. Totals include entries dated through Nov 30.");
  });

  it("says nothing when the range ends before the current month", () => {
    expect(inProgressNote("2026-10-31", today)).toBeNull();
  });
});
