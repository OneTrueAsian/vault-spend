// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentProps, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { InvestmentsView } from "../../investments/InvestmentsView";
import type { AllocationTarget, Holding } from "../../../shared/lib/types";
import { targetAllocationCard } from "./target_allocation";
import type { CardContext, InvestmentCardsData } from "./types";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const holding = (id: number, asset_class: string | null, value: string): Holding => ({
  id, account_id: 1, account_name: "Brokerage", symbol: `S${id}`, name: `S${id}`, shares: "1", price: value, cost_basis: "1.00",
  asset_class, value, gain_loss: "0.00", prev_close: null, day_gain_loss: null,
});
const holdings = [holding(1, "Cash", "100.00"), holding(2, "US stocks", "700.00"), holding(3, null, "200.00")];
const targets: AllocationTarget[] = [{ asset_class: "US stocks", percent: "60" }, { asset_class: "Cash", percent: "20" }, { asset_class: "Bonds", percent: "10" }];
const data = (over: Partial<InvestmentCardsData> = {}): InvestmentCardsData => ({
  holdings, history: [], targets, goal: { startingBalance: null, monthlyContribution: "0", annualReturnPct: "7", years: 20 },
  livePrices: null, moneyPutIn: null, moneyPutInFailed: false, ...over,
});
const ctx = (investmentCards?: InvestmentCardsData) => ({ investmentCards }) as CardContext;
const pageProps = {
  holdings, accounts: [], layoutWidgets: [], portfolioHistory: [], allocationTargets: targets, livePricesEnabled: false, initialTab: "mix",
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
const card = (investmentCards?: InvestmentCardsData) => show(targetAllocationCard.render(ctx(investmentCards), "summary"));
const heads = () => [...container.querySelectorAll("th")].map((th) => th.textContent);
const rows = () => [...container.querySelectorAll("tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent));

describe("target_allocation card (VS-120)", () => {
  it("shows the page's kinds, shares, targets, drift and total, as text", () => {
    show(<InvestmentsView {...pageProps} />);
    const section = container.querySelector("[data-target-allocation]")!;
    // The page's last row is the "Add a class" form.
    const page = [...section.querySelectorAll("tbody tr")].slice(0, -1).map((tr) => {
      const [kind, now, target, drift] = [...tr.querySelectorAll("td")];
      return [kind.textContent, now.textContent, `${target.querySelector("input")!.value}%`, drift.textContent];
    });
    const total = section.querySelector("[data-target-total]")!.textContent!;
    expect(page).toHaveLength(4);
    card(data());
    expect(heads()).toEqual(["Kind", "Now", "Target", "Drift"]);
    // A kind with no target has a dash on the card, where the page has an empty box.
    expect(rows()).toEqual(page.map(([kind, now, target, drift]) => [kind, now, target === "%" ? "—" : target, drift]));
    expect(container.textContent).toContain(total);
    expect(total).toBe("Targets add up to 90% — they should total 100%.");
    expect(rows()[0]).toEqual(["US stocks", "70.0%", "60%", "+10.0 pts over"]);
    expect(container.querySelector("input, button")).toBeNull();
    // Coloured like the page: a total that is not 100% warns, and a missing drift is muted.
    expect(container.querySelector("p")!.className).toBe("drift-over");
    expect(container.querySelector("tbody tr:nth-child(2) td:last-child span")!.className).toBe("account-col");
  });

  it("shows each kind's share and says so when no targets are set", () => {
    card(data({ targets: [] }));
    expect(heads()).toEqual(["Kind", "Now"]);
    expect(rows()).toEqual([["US stocks", "70.0%"], ["Other", "20.0%"], ["Cash", "10.0%"]]);
    expect(container.textContent).toContain("No targets set.");
  });

  it("says there are no holdings, even with saved targets, or that they are still loading", () => {
    card(data({ holdings: [] }));
    expect(container.textContent).toBe("Target allocationNo holdings yet.");
    card(undefined);
    expect(container.textContent).toBe("Target allocationLoading…");
  });

  it("opens Investments on Mix and targets", () => {
    expect(targetAllocationCard.target(ctx(data()))).toEqual({ page: "investments", tab: "mix" });
  });
});
