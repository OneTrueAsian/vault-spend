// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentProps, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Account, Asset } from "../../../shared/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));

import { AccountsView } from "../../transactions/AccountsView";
import { formatAmount } from "../../../shared/lib/format";
import { sumMoney } from "../../../shared/lib/money";
import { ownAndOweCard } from "./own_and_owe";
import type { CardContext } from "./types";

const account = (id: number, account_type: string, current_balance: string, over: Partial<Account> = {}): Account => ({
  id, name: `Account ${id}`, account_type, starting_balance: "0.00", current_balance, institution: null, mask: null, interest_rate: null,
  excluded_from_debt_payoff: false, member_id: null, member_name: null, checkpoint_date: null, icon_key: null, import_flip_signs: null, hidden: false, ...over,
});
const asset = (id: number, name: string, value: string, asset_type = "other"): Asset =>
  ({ id, name, asset_type, value, valued_on: "2026-10-01", notes: null, member_id: null, member_name: null }) as Asset;
const ctx = (accounts: Account[] = [], assets: Asset[] = []): CardContext => ({
  accounts, assets, transactions: [], familyMembers: [], reportsPreset: "last_6", reportSnapshot: null, reportSnapshotLoading: false,
  comparisons: null, reportSnapshotFailed: false, comparisonsFailed: false, formatAmount: (a) => formatAmount(a), onOpenReport: vi.fn(),
});
const pageProps = (accounts: Account[], assets: Asset[]) => ({
  accounts, assets, manualAssetsTotal: sumMoney(assets.map((a) => a.value)), netWorthHistory: [], accountContributionDeltas: [],
  familyMembers: [], layoutWidgets: [], onPinWidget: vi.fn(),
}) as unknown as ComponentProps<typeof AccountsView>;

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});
const show = async (node: ReactNode) => { await act(async () => root.render(node)); };
const card = (accounts?: Account[], assets?: Asset[]) => show(<div className="card">{ownAndOweCard.render(ctx(accounts, assets), "summary")}</div>);

// What both the page and the card draw inside [data-own-owe].
const drawn = () => {
  const scope = container.querySelector("[data-own-owe]")!;
  return {
    key: [...scope.querySelectorAll("[data-own-owe-key] li")].map((li) => [li.textContent, li.querySelector<HTMLElement>(".chart-legend-swatch")!.style.background]),
    bars: [...scope.querySelectorAll<HTMLElement>(".segment-bar-seg")].map((s) => [s.style.width, s.style.background]),
    totals: [...scope.querySelectorAll(".segment-bar-total")].map((s) => s.textContent),
    net: scope.querySelector("[data-own-owe-net]")!.textContent,
  };
};
const tile = (label: string) => [...container.querySelectorAll(".stat")].find((s) => s.querySelector(".stat-label")!.textContent === label)!.querySelector(".stat-value")!.textContent;

const ACCOUNTS = [
  account(1, "checking", "1200.50"), account(2, "investment", "5000.00", { hidden: true }),
  account(3, "credit", "600.00", { starting_balance: "1000.00" }), account(4, "loan", "250.00"),
];
const ASSETS = [asset(1, "Car", "9000.00", "vehicle")];

describe("What you own and owe card", () => {
  it.each([
    ["the usual mix", ACCOUNTS, ASSETS],
    ["an overpaid card", [account(1, "checking", "100.00"), account(3, "credit", "13000.00", { starting_balance: "1000.00" })], []],
  ])("draws the same bars, key and totals as the Accounts page: %s", async (_name, accounts, assets) => {
    await show(<AccountsView {...pageProps(accounts, assets)} />);
    const page = drawn();
    const own = tile("What you own");
    await card(accounts, assets);
    expect(drawn()).toEqual(page);
    expect(container.querySelector("[data-own-owe-total]")!.textContent).toBe(`What you own ${own}`);
  });

  it("counts a hidden account and says so", async () => {
    await card(ACCOUNTS, ASSETS);
    expect(container.textContent).toContain("$15,200.50");
    expect(container.querySelector(".hidden-accounts-note")!.textContent).toBe("Includes 1 hidden account.");
    await card([ACCOUNTS[0]]);
    expect(container.querySelector(".hidden-accounts-note")).toBeNull();
  });

  it("says when there is nothing, but draws property without any account", async () => {
    await card();
    expect(container.textContent).toContain("No accounts yet.");
    expect(container.querySelector("[data-own-owe]")).toBeNull();
    await card([], ASSETS);
    expect(container.textContent).not.toContain("No accounts yet.");
    expect(container.querySelector("[data-own-owe-net]")!.textContent).toBe("Net worth $9,000.00");
  });

  it("opens the Accounts page", () => {
    expect(ownAndOweCard.id).toBe("own_and_owe");
    expect(ownAndOweCard.target(ctx())).toEqual({ page: "accounts" });
  });
});
