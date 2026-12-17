// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentProps, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { InvestmentsView } from "../../investments/InvestmentsView";
import { formatAmount } from "../../../shared/lib/format";
import type { Holding } from "../../../shared/lib/types";
import { goalProjectionCard } from "./goal_projection";
import type { CardContext, InvestmentCardsData } from "./types";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const holdings: Holding[] = [{
  id: 1, account_id: 1, account_name: "Brokerage", symbol: "VTI", name: "VTI", shares: "1", price: "1500.00", cost_basis: "100.00",
  asset_class: null, value: "1500.00", gain_loss: "1400.00", prev_close: null, day_gain_loss: null,
}];
const goal: InvestmentCardsData["goal"] = { startingBalance: null, monthlyContribution: "0", annualReturnPct: "7", years: 20 };
const data = (over: Partial<InvestmentCardsData> = {}): InvestmentCardsData => ({
  holdings, history: [], targets: [], goal, livePrices: { enabled: false, lastTried: null }, moneyPutIn: null, moneyPutInFailed: false, ...over,
});
const ctx = (investmentCards?: InvestmentCardsData) => ({ investmentCards, accounts: [], formatAmount }) as unknown as CardContext;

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
const show = (node: ReactNode) => act(() => root.render(<>{node}</>));
const card = (investmentCards?: InvestmentCardsData) => show(goalProjectionCard.render(ctx(investmentCards), "summary"));
const texts = (selector: string) => [...container.querySelectorAll(selector)].map((el) => el.textContent);
const figures = () => ({ stats: texts(".stat"), chart: [...container.querySelectorAll("table")]
  .filter((t) => t.querySelector("caption")?.textContent === "Projected balance by year")
  .flatMap((t) => [...t.querySelectorAll("tbody tr")].map((tr) => tr.textContent)) });
const assumptions = () => texts("p.modal-message-secondary");

describe("goal_projection card (VS-120)", () => {
  it("shows the page's figures and line, from the portfolio's value or a typed one", () => {
    const cases = [
      { ...goal, monthlyContribution: "250" },
      { startingBalance: "5000", monthlyContribution: "100.5", annualReturnPct: "4.5", years: 10 },
    ];
    for (const saved of cases) {
      const props = {
        holdings, accounts: [], layoutWidgets: [], portfolioHistory: [], allocationTargets: [], livePricesEnabled: false,
        initialTab: "growth", goalProjection: saved,
      } as unknown as ComponentProps<typeof InvestmentsView>;
      show(<InvestmentsView {...props} />);
      const page = figures();
      expect(page.stats).toHaveLength(3);
      expect(page.chart).toHaveLength(saved.years + 1);
      card(data({ goal: saved }));
      expect(figures()).toEqual(page);
    }
    expect(container.textContent).toContain("Projected in 10 years");
  });

  it("writes the assumptions under the result, saying where the starting balance came from", () => {
    card(data());
    expect(assumptions()).toEqual([
      "Starting balance: $1,500.00 (your portfolio's value)", "Added each month: $0.00", "Yearly return: 7%", "Years: 20",
    ]);
    card(data({ goal: { startingBalance: "5000", monthlyContribution: "100.5", annualReturnPct: "4.5", years: 10 } }));
    expect(assumptions()).toEqual([
      "Starting balance: $5,000.00 (one you typed)", "Added each month: $100.50", "Yearly return: 4.5%", "Years: 10",
    ]);
    expect(container.textContent).not.toMatch(/inflation|today's dollars/i);
    expect(container.querySelector("input")).toBeNull();
  });

  it("asks for figures when there are no holdings, no typed balance and nothing added each month", () => {
    card(data({ holdings: [] }));
    expect(container.textContent).toBe("Goal projectionSet your figures in the Growth calculator.");
  });

  it("asks for figures without holdings whenever both the start and the monthly amount come to zero", () => {
    for (const startingBalance of ["0", "", "abc"]) {
      for (const monthlyContribution of ["0", "", "abc"]) {
        card(data({ holdings: [], goal: { ...goal, startingBalance, monthlyContribution } }));
        expect(container.textContent).toBe("Goal projectionSet your figures in the Growth calculator.");
      }
    }
  });

  it("projects without holdings once there is something to add or a typed balance, never calling $0.00 a portfolio", () => {
    card(data({ holdings: [], goal: { ...goal, monthlyContribution: "100" } }));
    expect(texts(".stat")).toHaveLength(3);
    expect(assumptions()[0]).toBe("Starting balance: none, as you have no holdings yet");
    card(data({ holdings: [], goal: { ...goal, startingBalance: "500" } }));
    expect(assumptions()[0]).toBe("Starting balance: $500.00 (one you typed)");
  });

  it("says a starting balance box that is empty or unreadable is not a typed figure", () => {
    for (const startingBalance of ["", "abc"]) {
      for (const over of [{}, { holdings: [], goal: { ...goal, startingBalance, monthlyContribution: "100" } }]) {
        card(data({ goal: { ...goal, startingBalance }, ...over }));
        expect(assumptions()[0]).toBe("Starting balance: $0.00 (the starting balance box is empty or not a number)");
      }
    }
    card(data({ goal: { ...goal, startingBalance: "0" } }));
    expect(assumptions()[0]).toBe("Starting balance: $0.00 (one you typed)");
  });

  it("says the figures are still loading", () => {
    card(undefined);
    expect(container.textContent).toBe("Goal projectionLoading…");
  });

  it("opens Investments on the Growth calculator", () => {
    expect(goalProjectionCard.target(ctx(data()))).toEqual({ page: "investments", tab: "growth" });
  });
});
