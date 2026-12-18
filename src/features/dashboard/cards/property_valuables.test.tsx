// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentProps, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Asset } from "../../../shared/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));

import { AccountsView } from "../../transactions/AccountsView";
import { formatAmount } from "../../../shared/lib/format";
import { sumMoney } from "../../../shared/lib/money";
import { propertyValuablesCard } from "./property_valuables";
import type { CardDetail } from "../../../shared/lib/dashboardLayout";
import type { CardContext } from "./types";

const asset = (id: number, name: string, value: string, asset_type = "other"): Asset =>
  ({ id, name, asset_type, value, valued_on: "2026-10-01", notes: null, member_id: null, member_name: null }) as Asset;
const ctx = (assets: Asset[] = []): CardContext => ({
  accounts: [], assets, transactions: [], familyMembers: [], reportsPreset: "last_6", reportSnapshot: null, reportSnapshotLoading: false,
  comparisons: null, reportSnapshotFailed: false, comparisonsFailed: false, formatAmount: (a) => formatAmount(a), onOpenReport: vi.fn(),
});
const pageProps = (assets: Asset[]) => ({
  accounts: [], assets, manualAssetsTotal: sumMoney(assets.map((a) => a.value)), netWorthHistory: [], accountContributionDeltas: [],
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
const card = (assets?: Asset[], detail: CardDetail = "summary") => show(<div className="card">{propertyValuablesCard.render(ctx(assets), detail)}</div>);
const cardRows = () => [...container.querySelectorAll("[data-property-row]")].map((row) =>
  [".account-name-cell", ".suggested-amt"].map((part) => row.querySelector(part)!.textContent));

const ASSETS = [
  asset(1, "Boat", "500.00"), asset(2, "Home", "250000.00", "real_estate"), asset(3, "Art", "500.00"),
  asset(4, "Car", "9000.00", "vehicle"), asset(5, "Ring", "1200.00"), asset(6, "Piano", "300.00"),
];

describe("Property and valuables card", () => {
  it("lists the page's rows, in the page's order, with the page's total and type names", async () => {
    await show(<AccountsView {...pageProps(ASSETS)} />);
    const section = container.querySelector("[data-property-assets]")!;
    const page = [...section.querySelectorAll("[data-asset-id]")].map((row) =>
      [".account-name-cell", ".bal"].map((part) => row.querySelector(part)!.textContent));
    const total = section.querySelector(".account-group-total")!.textContent;
    await card(ASSETS, "full");
    expect(cardRows()).toEqual(page);
    expect(container.querySelector(".account-group-total")!.textContent).toBe(total);
    expect([...container.querySelectorAll("[data-property-row] .account-col")].map((c) => c.textContent).slice(0, 2)).toEqual(["Real Estate", "Vehicle"]);
    expect(container.querySelector("[data-property-more]")).toBeNull();
  });

  it("shows the top 5 in Summary and says how many more there are", async () => {
    await card(ASSETS);
    expect(cardRows().map((r) => r[0])).toEqual(["Home", "Car", "Ring", "Art", "Boat"]);
    expect(container.querySelector("[data-property-more]")!.textContent).toBe("1 more");
    expect(container.querySelector(".account-group-total")!.textContent).toBe("$261,500.00");
  });

  it("breaks a long name with no spaces", async () => {
    await card([asset(1, "Supercalifragilisticexpialidocious-collection", "12.00")]);
    expect(container.querySelector<HTMLElement>("[data-property-row] .account-name-cell")!.style.overflowWrap).toBe("anywhere");
  });

  it("says when nothing has been added", async () => {
    await card();
    expect(container.textContent).toContain("No property or valuables added yet.");
    expect(cardRows()).toEqual([]);
  });

  it("opens the Accounts page", () => {
    expect(propertyValuablesCard.id).toBe("property_valuables");
    expect(propertyValuablesCard.target(ctx())).toEqual({ page: "accounts" });
  });
});
