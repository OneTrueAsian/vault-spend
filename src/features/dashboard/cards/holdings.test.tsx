// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentProps, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { InvestmentsView } from "../../investments/InvestmentsView";
import { formatAmount } from "../../../shared/lib/format";
import type { Account, Holding } from "../../../shared/lib/types";
import { holdingsCard } from "./holdings";
import type { CardContext, InvestmentCardsData } from "./types";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const holding = (id: number, account_id: number, symbol: string, value: string, over: Partial<Holding> = {}): Holding => ({
  id, account_id, account_name: account_id === 1 ? "Brokerage" : "Roth IRA", symbol, name: symbol, shares: "1", price: value, cost_basis: "100.00",
  asset_class: null, value, gain_loss: (Number(value) - 100).toFixed(2), prev_close: null, day_gain_loss: null, ...over,
});
const long = "Extraordinarily long account name (joint) \"retirement\" [rollover] savings";
const holdings = [
  holding(1, 1, "VTI", "900.00", { shares: "123.4567" }),
  holding(2, 1, "SMALL", "1.00"),
  holding(3, 2, "VTI", "2000.00", { account_name: long, prev_close: "1", day_gain_loss: "1.00" }),
  holding(4, 2, "BND", "50.00"),
  holding(5, 2, "CASH", "300.00"),
  holding(6, 2, "GLD", "500.00"),
];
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
const card = (investmentCards?: InvestmentCardsData) => show(holdingsCard.render(ctx(investmentCards), "summary"));
const rows = () => [...container.querySelectorAll("li")].map((li) =>
  ["symbol", "account", "value", "gain"].map((part) => li.querySelector(`[data-part="${part}"]`)!.textContent));

describe("holdings card (VS-120)", () => {
  it("lists the five largest, the same symbol once per account, with the page's value and gain", () => {
    show(<InvestmentsView {...pageProps()} />);
    // Value and gain/loss as the page's rows write them.
    const page = new Map([...container.querySelectorAll("table.ledger tbody tr")].map((tr) => {
      const cells = [...tr.querySelectorAll("td")];
      const account = tr.closest("table")!.parentElement!.previousElementSibling!.textContent!;
      return [`${cells[0].querySelector(".account-name-cell")!.textContent} ${account}`, [cells[4].textContent, cells[6].textContent]];
    }));
    card(data());
    expect(rows().map((r) => [r[0], r[1]])).toEqual([["VTI", long], ["VTI", "Brokerage"], ["GLD", "Roth IRA"], ["CASH", "Roth IRA"], ["BND", "Roth IRA"]]);
    for (const [symbol, account, value, gain] of rows()) expect([value, gain]).toEqual(page.get(`${symbol} ${account}`)!.map((t, i) => (i === 1 ? `Gain/loss ${t}` : t)));
    expect(rows()[0].slice(2)).toEqual(["$2,000.00", "Gain/loss +$1,900.00"]);
    expect(container.querySelector("table, button, input")).toBeNull();
  });

  it("sizes a loss line like a gain line", () => {
    card(data());
    const lines = [...container.querySelectorAll('[data-part="gain"]')];
    expect(lines.filter((l) => l.classList.contains("report-over-budget"))).toHaveLength(1);
    for (const line of lines) expect([line.textContent, line.classList.contains("account-col")]).toEqual([line.textContent, true]);
  });

  it("never shows share quantities, in text or in any attribute", () => {
    card(data());
    expect(container.innerHTML).not.toContain("123.4567");
  });

  it("says how fresh the prices are", () => {
    card(data());
    expect([...container.querySelectorAll("p")].map((p) => p.textContent)).toEqual(["1 of 6 priced today", "Prices are entered by hand."]);
    card(data({ livePrices: { enabled: true, lastTried: "2000-03-04 09:30" } }));
    expect(container.textContent).toContain("Live prices last tried Mar 4, 2000, 9:30 AM");
  });

  it("says there are no holdings, or that they are still loading", () => {
    card(data({ holdings: [] }));
    expect(container.textContent).toBe("HoldingsNo holdings yet.");
    card(undefined);
    expect(container.textContent).toBe("HoldingsLoading…");
  });

  it("opens Investments on Holdings", () => {
    expect(holdingsCard.target(ctx(data()))).toEqual({ page: "investments", tab: "holdings" });
  });
});
