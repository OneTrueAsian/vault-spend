// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentProps, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { InvestmentsView } from "../../investments/InvestmentsView";
import { startPrivacyMask } from "../../../shared/lib/privacy";
import type { Holding } from "../../../shared/lib/types";
import { allocationCard } from "./allocation";
import type { CardContext, InvestmentCardsData } from "./types";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Insertion order differs from size order, and the cents make each share depend on the total.
const holding = (id: number, asset_class: string | null, value: string): Holding => ({
  id, account_id: 1, account_name: "Brokerage", symbol: `S${id}`, name: `S${id}`, shares: "1", price: value, cost_basis: "1.00",
  asset_class, value, gain_loss: "0.00", prev_close: null, day_gain_loss: null,
});
const holdings = [holding(1, "Cash", "640.00"), holding(2, "US stocks", "14427.00"), holding(3, null, "4277.33")];
const data = (over: Partial<InvestmentCardsData> = {}): InvestmentCardsData => ({
  holdings, history: [], targets: [], goal: { startingBalance: null, monthlyContribution: "0", annualReturnPct: "7", years: 20 },
  livePrices: null, moneyPutIn: null, moneyPutInFailed: false, ...over,
});
const ctx = (investmentCards?: InvestmentCardsData) => ({ investmentCards }) as CardContext;
const pageProps = {
  holdings, accounts: [], layoutWidgets: [], portfolioHistory: [], allocationTargets: [], livePricesEnabled: false, initialTab: "mix",
  goalProjection: { startingBalance: null, monthlyContribution: "0", annualReturnPct: "7", years: 20 },
} as unknown as ComponentProps<typeof InvestmentsView>;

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
const card = (investmentCards?: InvestmentCardsData) => show(allocationCard.render(ctx(investmentCards), "summary"));
const legend = () => [...container.querySelectorAll(".donut-with-legend .chart-legend-item")]
  .map((el) => [el.textContent, el.querySelector<HTMLElement>(".chart-legend-swatch")!.style.background]);

describe("allocation card (VS-120)", () => {
  it("shows the page's ring legend: the same kinds, order, colours, amounts and shares", () => {
    show(<InvestmentsView {...pageProps} />);
    const page = legend();
    expect(page).toHaveLength(3);
    card(data());
    expect(legend()).toEqual(page);
    expect(page.map(([text]) => text)).toEqual(["Cash$640 (3%)", "US stocks$14.4k (75%)", "Other$4.3k (22%)"]);
    expect(container.querySelector(".reports-section-title")!.textContent).toBe("Allocation");
    expect(container.querySelector("button")).toBeNull();
  });

  it("says there are no holdings, or that they are still loading", () => {
    card(data({ holdings: [] }));
    expect(container.textContent).toBe("AllocationNo holdings yet.");
    card(undefined);
    expect(container.textContent).toBe("AllocationLoading…");
  });

  it("hides every amount with Hide amounts on, in text and attributes", () => {
    card(data());
    const stop = startPrivacyMask(container);
    try {
      expect(container.textContent).toContain("••••");
      expect(container.textContent).not.toMatch(/\$\s?\d/);
      for (const el of container.querySelectorAll("*")) for (const a of el.getAttributeNames()) expect(el.getAttribute(a)).not.toMatch(/\$\s?\d/);
    } finally {
      stop();
    }
  });

  it("opens Investments on Mix and targets", () => {
    expect(allocationCard.target(ctx(data()))).toEqual({ page: "investments", tab: "mix" });
  });
});
