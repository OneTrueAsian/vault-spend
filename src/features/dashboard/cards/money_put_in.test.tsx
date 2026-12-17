// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AccumulationSummaryCard } from "../../investments/AccumulationSection";
import { formatAmount } from "../../../shared/lib/format";
import type { CardDetail } from "../../../shared/lib/dashboardLayout";
import type { Account, InvestmentAccumulation } from "../../../shared/lib/types";
import { moneyPutInCard } from "./money_put_in";
import type { CardContext, InvestmentCardsData } from "./types";

const invokeMock = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const account = (id: number, name: string, current_balance: string, account_type = "investment") =>
  ({ id, name, account_type, current_balance }) as Account;
const accumulation = (account_id: number, total_in: string, withdraw_month: string | null, monthly_contribution: string | null = "100"): InvestmentAccumulation => ({
  account_id, months: [], total_in, total_out: "0.00", net: total_in, first_deposit: null, deposit_count: 0,
  plan: { monthly_contribution, annual_return_pct: "7", withdraw_month, withdraw_years: null },
});

const accounts = [account(1, "Roth IRA", "5000.00"), account(2, "Brokerage", "800.00"), account(3, "Old plan", "200.00"), account(4, "Everyday", "50.00", "checking")];
// One with a projection, one with a loss and no date, one whose date has passed.
const accumulations = [accumulation(1, "4000.00", "2046-06"), accumulation(2, "1000.00", null, null), accumulation(3, "100.00", "2020-01")];
const data = (over: Partial<InvestmentCardsData> = {}): InvestmentCardsData => ({
  holdings: [], history: [], targets: [], goal: { startingBalance: null, monthlyContribution: "0", annualReturnPct: "7", years: 20 },
  livePrices: null, moneyPutIn: { accumulations, inflationPct: "3" }, moneyPutInFailed: false, ...over,
});
const ctx = (investmentCards?: InvestmentCardsData, list = accounts) => ({ investmentCards, accounts: list, formatAmount }) as unknown as CardContext;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, 17, 12));
  window.localStorage.clear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  window.localStorage.clear();
  vi.useRealTimers();
});
const show = (node: ReactNode) => act(async () => root.render(<>{node}</>));
const card = (detail: CardDetail = "summary", investmentCards: InvestmentCardsData | undefined = data(), list = accounts) =>
  show(moneyPutInCard.render(ctx(investmentCards, list), detail));
const text = (selector: string) => container.querySelector(selector)?.textContent;
const table = () => [...container.querySelectorAll("table tr")].map((tr) => [...tr.children].map((c) => c.textContent));
const tiles = () => [...container.querySelectorAll(".stat")].map((s) => [...s.children].map((c) => c.textContent));

describe("money_put_in card (VS-120)", () => {
  for (const todays of ["0", "1"]) {
    it(`shows the page's table, totals and footnote, with today's dollars ${todays === "1" ? "on" : "off"}`, async () => {
      window.localStorage.setItem("vaultspend-todays-dollars", todays);
      invokeMock.mockImplementation(async (command: string) => (command === "list_investment_accumulation" ? accumulations : "3"));
      await show(<AccumulationSummaryCard accounts={accounts} onOpenAccount={() => {}} />);
      const page = table();
      const note = text("[data-acc-total-note]");
      const caption = text("[data-acc-total-caption]");
      expect(page).toHaveLength(5);
      expect(note).toContain("2 accounts have no usable withdraw date and aren't in it");
      expect(note!.includes("today's dollars at 3%/yr")).toBe(todays === "1");

      await card("full");
      // The card's total leaves the caption off: the note below the table says the same, and the column has no room for it.
      expect(table()).toEqual(page.map((row, i) => (i === page.length - 1 ? [...row.slice(0, 5), row[5]!.replace(caption!, "")] : row)));
      expect(container.textContent).toContain(note);
      expect(container.querySelector("button, a, input")).toBeNull();

      await card("summary");
      expect(container.querySelector("table")).toBeNull();
      const total = page[page.length - 1];
      expect(tiles()).toEqual([
        [total[1], "Cash invested"],
        [total[2], "Worth now"],
        [total[3], "Growth"],
        [total[4], "Monthly"],
        [total[5]!.replace(caption!, ""), "Projected", caption],
      ]);
      expect(container.textContent).toContain(note);
      expect(container.textContent).toContain("Projected figures use each account's saved plan.");
    });
  }

  it("changes only the projected figure with today's dollars", async () => {
    await card();
    const nominal = tiles();
    window.localStorage.setItem("vaultspend-todays-dollars", "1");
    await show(null);
    await card();
    expect(tiles().slice(0, 4)).toEqual(nominal.slice(0, 4));
    expect(tiles()[4][0]).not.toBe(nominal[4][0]);
  });

  it("says No date set and Date passed as the page does, and marks a loss", async () => {
    await card("full");
    expect(container.textContent).toContain("No date set");
    expect(container.textContent).toContain("Date passed");
    expect(container.textContent).toContain("Jun 2046");
    expect([...container.querySelectorAll("tbody .report-over-budget")].map((e) => e.textContent)).toEqual(["-$200.00"]);
  });

  it("shows a dash and asks for a withdraw date when nothing can be projected", async () => {
    await card("summary", data({ moneyPutIn: { accumulations: [accumulation(2, "1000.00", null)], inflationPct: "3" } }));
    expect(tiles()[4]).toEqual(["—", "Projected"]);
    expect(container.textContent).toContain("Set a withdraw date on an account's Details page to see a projection.");
  });

  it("mentions the saved plans only when something is projected", async () => {
    const nothing = data({ moneyPutIn: { accumulations: [accumulation(2, "1000.00", null)], inflationPct: "3" } });
    for (const detail of ["summary", "full"] as const) {
      await show(moneyPutInCard.render(ctx(nothing), detail));
      expect(container.textContent).not.toContain("Projected figures use each account's saved plan.");
    }
  });

  it("says each state in words", async () => {
    const only = async (words: string, investmentCards?: InvestmentCardsData, list = accounts) => {
      for (const detail of ["summary", "full"] as const) {
        await show(moneyPutInCard.render(ctx(investmentCards, list), detail));
        expect(container.textContent).toBe(`Accumulation & projection${words}`);
      }
    };
    await only("Loading…", undefined);
    await only("Loading…", data({ moneyPutIn: null }));
    // A failed read says so even while older figures are still held.
    await only("Couldn't load this. Open the full report to try again.", data({ moneyPutInFailed: true }));
    await only("No investment accounts yet. Add one on Accounts to see what you've put in and where it could grow.", data({ moneyPutIn: null }), [accounts[3]]);
    await only("Nothing to show for your investment accounts yet.", data({ moneyPutIn: { accumulations: [], inflationPct: "3" } }));
  });

  it("opens Investments on Money put in", () => {
    expect(moneyPutInCard.target(ctx(data()))).toEqual({ page: "investments", tab: "money-in" });
  });
});
