// @vitest-environment jsdom
// VS-120 O-1: the Dashboard's Investments tile reads account balances from the transaction snapshot,
// so a holdings change has to read the accounts again. The probe chains the three hooks as App does.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { invoke as native } from "@tauri-apps/api/core";
import { useApplicationCalls } from "../../shared/hooks/useApplicationCalls";
import { useTransactionData } from "../transactions/useTransactionData";
import { useInvestmentActions } from "./useInvestmentActions";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const context = { contractVersion: 1, generation: 3, sessionRevision: 7 };
/** The backend moves `local` on every write, and the account's balance follows its holdings. */
const snapshot = (writes: number) => ({
  contractVersion: 1, context, revision: { local: writes, external: 1 }, requestedIds: null, transactions: [],
  stats: { total: 0, auto_categorized: 0, user_confirmed: 0, uncategorized: 0 },
  accounts: [{ id: 1, name: "Brokerage", account_type: "investment", starting_balance: "0", current_balance: String(100 + writes),
    institution: null, mask: null, interest_rate: null, excluded_from_debt_payoff: false, member_id: null, member_name: null,
    checkpoint_date: null, icon_key: null, import_flip_signs: null, hidden: false }],
  categories: [], categoryIcons: [], flags: [], tags: [], members: [],
});

let writes: number;
let failWrite: boolean;
let failSnapshot: boolean;
let holdingsSuperseded: boolean;
const setStatus = vi.fn();
let root: Root;
let data: ReturnType<typeof useTransactionData>;
let actions: ReturnType<typeof useInvestmentActions>;

function Probe() {
  data = useTransactionData();
  const { call } = useApplicationCalls(data.call);
  actions = useInvestmentActions({
    refreshHoldings: async () => { if (holdingsSuperseded) throw { code: "superseded", message: "A newer data load replaced this request." }; },
    invoke: call, rereadAccounts: data.refreshAfterPending, setStatus,
    refreshLivePriceSettings: async () => {}, refreshAssets: async () => {},
  });
  return null;
}

const snapshotReads = () => vi.mocked(native).mock.calls.filter(([command]) => command === "get_transaction_snapshot_compact").length;
const balance = () => data.snapshot?.accounts[0].current_balance;

beforeEach(async () => {
  vi.resetAllMocks();
  writes = 0;
  failWrite = false;
  failSnapshot = false;
  holdingsSuperseded = false;
  vi.mocked(native).mockImplementation(async (command) => {
    if (command === "get_transaction_context") return context;
    if (command === "get_transaction_snapshot_compact") {
      if (failSnapshot) throw { code: "internal_error", message: "Fixture read failure" };
      return snapshot(writes);
    }
    if (failWrite) throw { code: "internal_error", message: "Fixture write failure" };
    writes += 1;
    return command === "refresh_live_prices" ? { updated: ["VTI"], failed: [] } : null;
  });
  root = createRoot(document.createElement("div"));
  act(() => root.render(<Probe />));
  await act(async () => { await data.refresh(); });
});
afterEach(() => act(() => root.unmount()));

const changes: [string, () => Promise<void>][] = [
  ["create_holding", () => actions.handleCreateHolding(1, "VTI", "Total market", "1", "10", "9", null)],
  ["update_holding_price", () => actions.handleUpdateHoldingPrice(1, "11")],
  ["delete_holding", () => actions.handleDeleteHolding(1)],
  ["refresh_live_prices", () => actions.handleRefreshLivePrices()],
];

describe.each(changes)("after %s", (command, run) => {
  it("reads the accounts again", async () => {
    await act(async () => { await run(); });
    expect(native).toHaveBeenCalledWith(command, expect.anything());
    expect(snapshotReads()).toBe(2);
    expect(balance()).toBe("101");
  });

  it("shows no error when only the account re-read fails", async () => {
    failSnapshot = true;
    await act(async () => { await run(); });
    expect(setStatus.mock.calls.map(([text]) => text)).not.toContain("Fixture read failure");
    // A price refresh still reports what it did.
    expect(setStatus).toHaveBeenCalledTimes(command === "refresh_live_prices" ? 1 : 0);
  });

  it.runIf(command !== "refresh_live_prices")("shows no error when a newer load replaced the holdings read", async () => {
    holdingsSuperseded = true;
    await act(async () => { await run(); });
    expect(setStatus).not.toHaveBeenCalled();
  });

  it("does not read them again when the change fails", async () => {
    failWrite = true;
    await act(async () => { await run(); });
    expect(snapshotReads()).toBe(1);
    expect(setStatus).toHaveBeenCalledWith("Fixture write failure");
  });
});

it("leaves an account read that fails to the read state's own banner", async () => {
  failSnapshot = true;
  await act(async () => { await actions.handleUpdateHoldingPrice(1, "11"); });
  expect(data.error?.message).toBe("Fixture read failure");
  expect(setStatus).not.toHaveBeenCalled();
});

it("lets a read that was already running finish, then reads the accounts again", async () => {
  const reply = vi.mocked(native).getMockImplementation()!;
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  vi.mocked(native).mockImplementationOnce(async () => { await held; return snapshot(0); });
  let mine!: Promise<unknown>, changing!: Promise<void>;
  act(() => { mine = data.refresh(); });
  await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });
  act(() => { changing = actions.handleRefreshLivePrices(); });
  await act(async () => { for (let i = 0; i < 50; i++) await Promise.resolve(); });
  expect(native).toHaveBeenCalledWith("refresh_live_prices", expect.anything());
  expect(snapshotReads()).toBe(2);
  vi.mocked(native).mockImplementation(reply);
  await act(async () => {
    release();
    await expect(mine).resolves.toMatchObject({ revision: { local: 0 } });
    await changing;
  });
  expect(snapshotReads()).toBe(3);
  expect(balance()).toBe("101");
});

it("says nothing when a newer read replaces the one it asked for", async () => {
  await act(async () => {
    const changing = actions.handleUpdateHoldingPrice(1, "11");
    // Start the newer read only once the action's own read is in flight.
    for (let i = 0; i < 50 && snapshotReads() < 2; i++) await Promise.resolve();
    expect(snapshotReads()).toBe(2);
    await Promise.all([changing, data.refresh()]);
  });
  expect(setStatus).not.toHaveBeenCalled();
  expect(balance()).toBe("101");
});
