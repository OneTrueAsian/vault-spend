// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentProps, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { InvestmentsView } from "../../investments/InvestmentsView";
import { formatAmount } from "../../../shared/lib/format";
import type { Account, Holding, PortfolioPoint } from "../../../shared/lib/types";
import { portfolioHistoryCard } from "./portfolio_history";
import type { CardContext, InvestmentCardsData } from "./types";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const holding = (id: number, account_id: number, symbol: string, value: string, over: Partial<Holding> = {}): Holding => ({
  id, account_id, account_name: account_id === 1 ? "Brokerage" : "Roth IRA", symbol, name: symbol, shares: "1", price: value, cost_basis: "100.00",
  asset_class: null, value, gain_loss: (Number(value) - 100).toFixed(2), prev_close: null, day_gain_loss: null, ...over,
});
const holdings = [holding(1, 1, "VTI", "1500.00")];
const points: PortfolioPoint[] = [{ date: "2000-03-04", value: "1000.00" }, { date: "2000-03-09", value: "1200.00" }, { date: "2001-01-02", value: "1500.00" }];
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
const card = (investmentCards?: InvestmentCardsData) => show(portfolioHistoryCard.render(ctx(investmentCards), "summary"));
const chartRows = (within = "") => [...container.querySelectorAll(`${within} table tbody tr`)].map((tr) => tr.textContent);

describe("portfolio_history card (VS-120)", () => {
  it("draws the page's line and names the dates it covers", () => {
    show(<InvestmentsView {...pageProps({ portfolioHistory: points })} />);
    const page = chartRows("[data-portfolio-history]");
    expect(page).toHaveLength(3);
    card(data({ history: points }));
    expect(chartRows()).toEqual(page);
    expect(container.querySelector("p")!.textContent).toBe("Mar 4, 2000 to Jan 2, 2001");
  });

  it("gives the page's sentence with fewer than two points", () => {
    for (const history of [[], points.slice(0, 1)]) {
      show(<InvestmentsView {...pageProps({ portfolioHistory: history })} />);
      const page = container.querySelector("[data-portfolio-history] p")!.textContent!;
      card(data({ history }));
      expect(container.querySelector("p")!.textContent).toBe(page);
      expect(container.querySelector("svg")).toBeNull();
    }
    expect(container.textContent).toContain("(first point: $1,000.00 on Mar 4, 2000).");
  });

  it("says there are no holdings, even with old snapshots, or that they are still loading", () => {
    card(data({ holdings: [], history: points }));
    expect(container.textContent).toBe("Portfolio value over timeNo holdings yet.");
    card(undefined);
    expect(container.textContent).toBe("Portfolio value over timeLoading…");
  });

  it("keeps the date labels clear of each other at the narrowest Size, for any series length", () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ width: 240 } as DOMRect);
    try {
      const day = (i: number) => new Date(Date.UTC(2000, 10, 1 + i)).toISOString().slice(0, 10);
      const crowded: number[] = [];
      for (const n of [...Array.from({ length: 59 }, (_, i) => i + 2), 90, 180, 365, 730]) {
        card(data({ history: Array.from({ length: n }, (_, i) => ({ date: day(i), value: String(1000 + i) })) }));
        const xs = [...container.querySelectorAll('svg text.axis-label[text-anchor="middle"]')].map((t) => Number(t.getAttribute("x")));
        expect(xs.length).toBeGreaterThanOrEqual(2);
        // "Nov 23" at 12px is about 6 x 0.62 x 12 = 45 wide; centres closer than that run together.
        if (xs.some((x, i) => i > 0 && x - xs[i - 1] < 45)) crowded.push(n);
      }
      expect(crowded).toEqual([]);
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });

  it("opens Investments on Holdings", () => {
    expect(portfolioHistoryCard.target(ctx(data()))).toEqual({ page: "investments", tab: "holdings" });
  });
});
