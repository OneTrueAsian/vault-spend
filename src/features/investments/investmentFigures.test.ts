import type { Account } from "../../shared/lib/types";
import { describe, expect, it } from "vitest";
import { accumulationRows, donutData, driftText, goalFigures, historyPendingText, portfolioTotals, priceFreshness, targetsSummary, topHoldings } from "./investmentFigures";

const h = (asset_class: string | null, value: string) => ({ asset_class, value });

describe("donutData", () => {
  it("adds each kind up in the order the kinds first appear, not by size, with no kind counted as Other", () => {
    expect(donutData([h("Cash", "1.00"), h(null, "5.00"), h("Bonds", "900.00"), h("Cash", "2.50")])).toEqual([
      { label: "Cash", value: 3.5, color: "var(--cat-1)" },
      { label: "Other", value: 5, color: "var(--cat-2)" },
      { label: "Bonds", value: 900, color: "var(--cat-3)" },
    ]);
    expect(donutData([])).toEqual([]);
  });
});

describe("driftText", () => {
  it("says how far off a kind is, and over or under only from 5 points", () => {
    expect(driftText({ driftPoints: 5 })).toBe("+5.0 pts over");
    expect(driftText({ driftPoints: 4.9 })).toBe("+4.9 pts");
    expect(driftText({ driftPoints: 0 })).toBe("0.0 pts");
    expect(driftText({ driftPoints: -4.9 })).toBe("-4.9 pts");
    expect(driftText({ driftPoints: -12.34 })).toBe("-12.3 pts under");
    expect(driftText({ driftPoints: null })).toBe("—");
  });
});

describe("targetsSummary", () => {
  const of = (...percents: string[]) => targetsSummary(percents.map((percent) => ({ percent })));
  it("says when there are no targets, and whether they total 100%", () => {
    expect(of()).toBe("No targets set.");
    expect(of("", "0")).toBe("No targets set.");
    expect(of("60", "40")).toBe("Targets add up to 100%.");
    expect(of("99.96")).toBe("Targets add up to 100%.");
    expect(of("60", "30")).toBe("Targets add up to 90% — they should total 100%.");
    expect(of("60.25", "50")).toBe("Targets add up to 110.3% — they should total 100%.");
  });
});

const holding = (value: string, cost_basis: string, day: [string, string, string] | null = null, symbol = "VTI", account_name = "Brokerage") => ({
  symbol, account_name, value, cost_basis, day_gain_loss: day && day[0], prev_close: day && day[1], shares: day ? day[2] : "1",
});

describe("portfolioTotals", () => {
  it("adds up value, cost and gain, and today's change over only the holdings priced today", () => {
    expect(portfolioTotals([holding("110.00", "80.00", ["10.00", "50", "2"]), holding("90.00", "100.00")])).toEqual({
      totalValue: 200, totalCost: 180, totalGain: 20, holdingsWithDayCount: 1, totalDayGain: 10, totalDayGainPct: 10,
    });
  });

  it("has no percentage when nothing is priced today", () => {
    expect(portfolioTotals([holding("5.00", "5.00")]).totalDayGainPct).toBeNull();
    expect(portfolioTotals([])).toMatchObject({ totalValue: 0, totalGain: 0, holdingsWithDayCount: 0, totalDayGainPct: null });
  });
});

describe("topHoldings", () => {
  it("takes the largest by value, ties in the page's order, one row per holding even for the same symbol", () => {
    const all = [holding("5.00", "1", null, "A"), holding("900.00", "1", null, "VTI", "Roth"), holding("5.00", "1", null, "B"), holding("900.00", "1", null, "VTI", "Brokerage"), holding("1000.00", "1", null, "C"), holding("1.00", "1", null, "D")];
    expect(topHoldings(all, 5).map((h) => `${h.symbol} ${h.account_name}`)).toEqual(["C Brokerage", "VTI Roth", "VTI Brokerage", "A Brokerage", "B Brokerage"]);
    expect(all[0].symbol).toBe("A");
    expect(topHoldings([], 5)).toEqual([]);
  });
});

describe("priceFreshness", () => {
  const two = [{ day_gain_loss: "1.00" }, { day_gain_loss: null }];
  it("says how many are priced today and when live prices were last tried", () => {
    expect(priceFreshness(two, { enabled: true, lastTried: "2000-03-04 17:05" })).toEqual(["1 of 2 priced today", "Live prices last tried Mar 4, 2000, 5:05 PM"]);
    expect(priceFreshness(two, { enabled: true, lastTried: null })).toEqual(["1 of 2 priced today", "Live prices haven't been tried yet."]);
  });

  it("says prices are entered by hand with live prices off, and only the count before the setting is read", () => {
    expect(priceFreshness([two[1]], { enabled: false, lastTried: "2000-03-04 17:05" })).toEqual(["0 of 1 priced today", "Prices are entered by hand."]);
    expect(priceFreshness([two[0]], null)).toEqual(["1 of 1 priced today"]);
  });
});

describe("historyPendingText", () => {
  const start = "Vault Spend records your portfolio's value each day you open it or refresh prices, so this chart fills in as time passes";
  it("names the first point once there is one", () => {
    expect(historyPendingText([], (a) => `$${a}`)).toBe(`${start}.`);
    expect(historyPendingText([{ date: "2000-03-04", value: "12.00" }], (a) => `$${a}`)).toBe(`${start} (first point: $12.00 on Mar 4, 2000).`);
  });
});

describe("goalFigures", () => {
  const saved = { startingBalance: null, monthlyContribution: "100", annualReturnPct: "0", years: 5 };

  it("starts from the portfolio's value until a figure is typed", () => {
    const untyped = goalFigures(saved, 1000.5);
    expect(untyped).toMatchObject({ startingBalance: "1000.50", start: 1000.5, monthly: 100, returnPct: 0, years: 5 });
    expect(untyped).toMatchObject({ final: 7000.5, contributed: 7000.5, growth: 0 });
    expect(untyped.points.map((p) => p.year)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(goalFigures({ ...saved, startingBalance: "250" }, 1000.5)).toMatchObject({ startingBalance: "250", start: 250, contributed: 6250 });
  });

  it("reads an empty or unreadable box as zero, as the page does", () => {
    expect(goalFigures({ ...saved, startingBalance: "", monthlyContribution: "abc", annualReturnPct: "" }, 1000)).toMatchObject({
      startingBalance: "", start: 0, monthly: 0, returnPct: 0, final: 0, contributed: 0, growth: 0,
    });
  });

  it("counts what the return adds on top of what was put in", () => {
    const { final, contributed, growth } = goalFigures({ ...saved, annualReturnPct: "12" }, 1000);
    expect(contributed).toBe(7000);
    expect(growth).toBeCloseTo(final - 7000);
    expect(growth).toBeGreaterThan(0);
  });
});

describe("accumulationRows", () => {
  const account = (id: number, current_balance: string, account_type = "investment") => ({ id, name: `A${id}`, account_type, current_balance }) as Account;
  const acc = (account_id: number, total_in: string, withdraw_month: string | null) => ({
    account_id, months: [], total_in, total_out: "0.00", net: total_in, first_deposit: null, deposit_count: 0,
    plan: { monthly_contribution: "0", annual_return_pct: "0", withdraw_month, withdraw_years: null },
  });
  const accounts = [account(1, "500.00"), account(2, "300.00"), account(3, "9.00", "checking"), account(4, "1.00")];
  const list = [acc(1, "400.00", "2036-12"), acc(2, "350.00", null), acc(3, "1.00", null)];

  it("has a row for each investment account with figures, in the accounts' order, and their totals", () => {
    const f = accumulationRows(accounts, [...list].reverse(), "3", false, "2026-12-17");
    expect(f.rows.map((r) => [r.account.id, r.projectedDate])).toEqual([[1, "Dec 2036"], [2, null]]);
    expect(f).toMatchObject({ invested: 750, worth: 800, growth: 50, monthly: 0, projected: 500, caption: "each at its own date · 1 left out" });
    expect(f.note).toBe("The projected total adds each account's number at its own withdraw date; 1 account has no usable withdraw date and isn't in it.");
  });

  it("puts only the projected figure in today's dollars, and says so", () => {
    const f = accumulationRows(accounts, list, "3", true, "2026-12-17");
    expect(f).toMatchObject({ invested: 750, worth: 800 });
    expect(f.projected).toBeCloseTo(500 / 1.03 ** 10, 6);
    expect(f.note).toContain(" — all in today's dollars at 3%/yr.");
  });

  it("has no projected total when no account has a usable date", () => {
    const f = accumulationRows(accounts, [list[1]], "3", false, "2026-12-17");
    expect(f.projected).toBeNull();
    expect(f.note).toBe("Set a withdraw date on an account's Details page to see a projection.");
  });
});
