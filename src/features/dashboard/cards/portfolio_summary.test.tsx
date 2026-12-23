// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentProps, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { InvestmentsView } from "../../investments/InvestmentsView";
import { formatAmount } from "../../../shared/lib/format";
import type { Account, Holding } from "../../../shared/lib/types";
import { portfolioSummaryCard } from "./portfolio_summary";
import type { CardContext, InvestmentCardsData } from "./types";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const holding = (id: number, account_id: number, symbol: string, value: string, over: Partial<Holding> = {}): Holding => ({
  id, account_id, account_name: account_id === 1 ? "Brokerage" : "Roth IRA", symbol, name: symbol, shares: "1", price: value, cost_basis: "100.00",
  asset_class: null, value, gain_loss: (Number(value) - 100).toFixed(2), prev_close: null, day_gain_loss: null, ...over,
});
const holdings = [
  holding(1, 1, "VTI", "1500.00", { prev_close: "1450", day_gain_loss: "50.00" }),
  holding(2, 2, "BND", "40.00"),
];
const account = (id: number, current_balance: string, account_type = "investment") => ({ id, account_type, current_balance }) as Account;
const data = (over: Partial<InvestmentCardsData> = {}): InvestmentCardsData => ({
  holdings, history: [], targets: [], goal: { startingBalance: null, monthlyContribution: "0", annualReturnPct: "7", years: 20 },
  livePrices: { enabled: false, lastTried: null }, moneyPutIn: null, moneyPutInFailed: false, ...over,
});
const ctx = (investmentCards?: InvestmentCardsData, accounts: Account[] = []) => ({ investmentCards, accounts, formatAmount }) as unknown as CardContext;
const pageProps = (over: Record<string, unknown> = {}) => ({
  holdings, accounts: [], layoutWidgets: [], portfolioHistory: [], allocationTargets: [], livePricesEnabled: false, initialTab: "holdings",
  goalProjection: { startingBalance: null, monthlyContribution: "0", annualReturnPct: "7", years: 20 }, ...over,
}) as unknown as ComponentProps<typeof InvestmentsView>;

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
const card = (investmentCards?: InvestmentCardsData, accounts: Account[] = []) => show(portfolioSummaryCard.render(ctx(investmentCards, accounts), "summary"));
// Each figure as label, value and the percentage under it; the card says "priced today" once, below the figures.
const figures = () => [...container.querySelectorAll(".stat")].map((el) =>
  [el.querySelector(".stat-label")!.textContent, el.querySelector(".stat-value")!.textContent, el.querySelector(".stat-delta.up, .stat-delta.down")?.textContent ?? ""]);
const lines = () => [...container.querySelectorAll("p")].map((p) => p.textContent);
const note = "Accounts without holdings aren't included.";

describe("portfolio_summary card (VS-120)", () => {
  it("shows the page's four figures with its labels, as text", () => {
    show(<InvestmentsView {...pageProps()} />);
    const page = figures();
    expect(page.map((f) => f[0])).toEqual(["Portfolio value", "What you paid", "Total gain/loss", "Today's gain/loss"]);
    card(data());
    expect(figures()).toEqual(page);
    expect(figures()[2]).toEqual(["Total gain/loss", "+$1,340.00", ""]);
    expect(figures()[3]).toEqual(["Today's gain/loss", "+$50.00", "▲ 3.45%"]);
    expect(container.querySelector("button, input")).toBeNull();
  });

  it("marks a loss and shows a dash when nothing is priced today, as the page does", () => {
    const down = [holding(1, 1, "VTI", "40.00")];
    show(<InvestmentsView {...pageProps({ holdings: down })} />);
    const page = figures();
    card(data({ holdings: down }));
    expect(figures()).toEqual(page);
    expect(figures()[3]).toEqual(["Today's gain/loss", "—", ""]);
    expect([...container.querySelectorAll(".stat-value.report-over-budget")].map((el) => el.textContent)).toEqual(["-$60.00"]);
  });

  it("says how fresh the prices are, with live prices off and on", () => {
    card(data());
    expect(lines()).toEqual(["1 of 2 priced today", "Prices are entered by hand."]);
    card(data({ livePrices: { enabled: true, lastTried: "2000-03-04 09:30" } }));
    expect(lines()).toEqual(["1 of 2 priced today", "Live prices last tried Mar 4, 2000, 9:30 AM"]);
  });

  it("says accounts are left out only when an investment account with a balance has no holdings", () => {
    card(data(), [account(1, "1500.00"), account(3, "0.00"), account(4, "900.00", "checking")]);
    expect(container.textContent).not.toContain(note);
    card(data(), [account(1, "1500.00"), account(3, "-5.00")]);
    expect(lines()).toContain(note);
  });

  it("never reads as a $0 portfolio with no holdings, and says when still loading", () => {
    card(data({ holdings: [] }), [account(3, "900.00")]);
    expect(container.textContent).toBe("Portfolio summaryNo holdings yet.");
    card(undefined);
    expect(container.textContent).toBe("Portfolio summaryLoading…");
  });

  it("opens Investments on Holdings", () => {
    expect(portfolioSummaryCard.target(ctx(data()))).toEqual({ page: "investments", tab: "holdings" });
  });
});
