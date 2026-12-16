// @vitest-environment jsdom
//
// VS-113: the choices made on report pages are kept per profile.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Account } from "./types";
import {
  DEFAULT_REPORT_SELECTIONS,
  loadReportSelections,
  parseReportSelections,
  saveReportSelections,
  savedTopMerchantsMonth,
  topMerchantsMonthFor,
  useReportSelections,
  type ReportSelections,
} from "./reportSelections";

const store = vi.hoisted(() => ({
  raw: null as string | null,
  /** Set to hold the next read back until the test releases it. */
  hold: null as null | Promise<void>,
  /** Set to make reads throw. */
  broken: false,
  writes: [] as { key: string; value: string; generation: number }[],
  generation: 4,
}));
vi.mock("./profileUiState", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./profileUiState")>()),
  getCurrentGeneration: async () => store.generation,
  getProfileUiState: async () => {
    await store.hold;
    if (store.broken) throw new Error("read failed");
    return store.raw;
  },
  setProfileUiState: async (key: string, value: string, generation: number) => {
    store.writes.push({ key, value, generation });
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const SAVED: ReportSelections = {
  reportsPreset: "last_12",
  cashFlowRange: 6,
  compareLastYear: true,
  topMerchantsMonth: { year: 2026, month: 9 },
  forecastDays: 90,
  debt: { strategy: "avalanche", extraPayment: "150", minimums: { 7: "25", 8: "40" } },
  goalProjection: { startingBalance: "1000", monthlyContribution: "200", annualReturnPct: "5", years: 30 },
};

beforeEach(() => {
  store.raw = null;
  store.hold = null;
  store.broken = false;
  store.writes = [];
  store.generation = 4;
});

describe("parseReportSelections", () => {
  it("starts from the pages' own defaults", () => {
    expect(DEFAULT_REPORT_SELECTIONS).toEqual({
      reportsPreset: "last_6",
      cashFlowRange: 3,
      compareLastYear: false,
      topMerchantsMonth: null,
      forecastDays: 30,
      debt: { strategy: "snowball", extraPayment: "0", minimums: {} },
      goalProjection: { startingBalance: null, monthlyContribution: "0", annualReturnPct: "7", years: 20 },
    });
    for (const raw of [null, "", "not json", "null", "[]", "3"]) expect(parseReportSelections(raw)).toEqual(DEFAULT_REPORT_SELECTIONS);
  });

  it("reads back what was saved", () => {
    expect(parseReportSelections(JSON.stringify(SAVED))).toEqual(SAVED);
  });

  it("drops only the fields it cannot use", () => {
    const parsed = parseReportSelections(
      JSON.stringify({
        ...SAVED,
        reportsPreset: "last_99",
        cashFlowRange: 4,
        compareLastYear: "yes",
        topMerchantsMonth: { year: 2026, month: 13 },
        forecastDays: 0,
        debt: { strategy: "guess", extraPayment: "150", minimums: { 7: "25", 8: 40, nope: "1" } },
        goalProjection: { startingBalance: 5, monthlyContribution: "200", annualReturnPct: null, years: 7 },
      }),
    );
    expect(parsed).toEqual({
      ...DEFAULT_REPORT_SELECTIONS,
      debt: { strategy: "snowball", extraPayment: "150", minimums: { 7: "25" } },
      goalProjection: { startingBalance: null, monthlyContribution: "200", annualReturnPct: "7", years: 20 },
    });
  });
});

describe("an emptied starting balance", () => {
  it("loads as null, so the calculator follows the portfolio total again", () => {
    for (const startingBalance of ["", "   "]) {
      const raw = JSON.stringify({ ...SAVED, goalProjection: { ...SAVED.goalProjection, startingBalance } });
      expect(parseReportSelections(raw).goalProjection).toEqual({ ...SAVED.goalProjection, startingBalance: null });
    }
  });
});

describe("the Top merchants month", () => {
  it("stores the current month as null, so it moves on when the month does", () => {
    const november = new Date(2026, 10, 30, 23);
    const stored = savedTopMerchantsMonth(2026, 11, november);
    expect(stored).toBeNull();
    expect(topMerchantsMonthFor(stored, november)).toEqual({ year: 2026, month: 11 });
    expect(topMerchantsMonthFor(stored, new Date(2026, 11, 1))).toEqual({ year: 2026, month: 12 });
  });

  it("keeps an earlier month of this year", () => {
    const stored = savedTopMerchantsMonth(2026, 9, new Date(2026, 10, 16));
    expect(stored).toEqual({ year: 2026, month: 9 });
    expect(topMerchantsMonthFor(stored, new Date(2026, 11, 1))).toEqual({ year: 2026, month: 9 });
  });

  it("shows the current month for one the month menu no longer offers", () => {
    expect(topMerchantsMonthFor({ year: 2026, month: 9 }, new Date(2027, 0, 5))).toEqual({ year: 2027, month: 1 });
    expect(topMerchantsMonthFor({ year: 2026, month: 12 }, new Date(2026, 10, 5))).toEqual({ year: 2026, month: 11 });
  });
});

describe("loading and saving", () => {
  it("reads and writes the profile's report_selections key", async () => {
    store.raw = JSON.stringify(SAVED);
    expect(await loadReportSelections()).toEqual(SAVED);
    await saveReportSelections(SAVED, Promise.resolve(4));
    expect(store.writes).toEqual([{ key: "report_selections", value: JSON.stringify(SAVED), generation: 4 }]);
  });
});

describe("useReportSelections", () => {
  let host: HTMLDivElement, root: Root, mounted: boolean;
  let selections: ReportSelections;
  let change: ReturnType<typeof useReportSelections>[1];
  let status: ReturnType<typeof useReportSelections>[2];
  const account = (id: number) => ({ id }) as Account;

  function Probe({ accounts, loaded }: { accounts: Account[]; loaded: boolean }) {
    [selections, change, status] = useReportSelections(accounts, loaded);
    return null;
  }
  const show = (accounts: Account[] = [account(7), account(8)], loaded = true) =>
    act(async () => root.render(<Probe accounts={accounts} loaded={loaded} />));
  const written = () => store.writes.map((w) => JSON.parse(w.value) as ReportSelections);
  function holdRead() {
    let release!: () => void;
    store.hold = new Promise<void>((resolve) => (release = resolve));
    return () => act(async () => release());
  }
  const unmount = () => {
    if (mounted) act(() => root.unmount());
    mounted = false;
  };

  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    mounted = true;
  });
  afterEach(() => {
    unmount();
    host.remove();
  });

  it("says whether the saved choices are still loading, loaded, or could not be read", async () => {
    store.raw = JSON.stringify(SAVED);
    const release = holdRead();
    await show();
    expect(status).toBe("loading");
    await release();
    expect(status).toBe("loaded");
    unmount();
    store.hold = null;
    store.broken = true;
    root = createRoot(host);
    mounted = true;
    await show();
    expect(status).toBe("failed");
  });

  it("gives the saved choices once read, and saves a change", async () => {
    store.raw = JSON.stringify(SAVED);
    await show();
    expect(selections).toEqual(SAVED);
    expect(store.writes).toEqual([]);
    await act(async () => change((s) => ({ ...s, forecastDays: 60 })));
    expect(selections.forecastDays).toBe(60);
    expect(written()).toEqual([{ ...SAVED, forecastDays: 60 }]);
  });

  it("keeps a change made while the choices were still loading, and every other saved choice", async () => {
    store.raw = JSON.stringify(SAVED);
    const release = holdRead();
    await show();
    await act(async () => change((s) => ({ ...s, debt: { ...s.debt, extraPayment: "9" } })));
    expect(selections.debt.extraPayment).toBe("9");
    expect(store.writes).toEqual([]); // saving now would replace the choices not yet read
    await release();
    const merged = { ...SAVED, debt: { ...SAVED.debt, extraPayment: "9" } };
    expect(selections).toEqual(merged);
    expect(written()).toEqual([merged]);
  });

  it("writes nothing when the profile is locked or switched before the load finishes", async () => {
    store.raw = JSON.stringify(SAVED);
    const release = holdRead();
    await show();
    await act(async () => change((s) => ({ ...s, forecastDays: 60 })));
    unmount();
    store.generation = 5;
    await release();
    expect(store.writes).toEqual([]);
  });

  it("writes nothing for the rest of the session after the saved choices could not be read", async () => {
    store.broken = true;
    const release = holdRead();
    await show([account(7)]);
    await act(async () => change((s) => ({ ...s, forecastDays: 60 })));
    await release();
    expect(selections.forecastDays).toBe(60);
    store.broken = false;
    await act(async () => change((s) => ({ ...s, forecastDays: 90 })));
    expect(selections.forecastDays).toBe(90);
    expect(store.writes).toEqual([]);
  });

  it("saves under the profile generation read when the choices were loaded", async () => {
    await show();
    store.generation = 5;
    await act(async () => change((s) => ({ ...s, forecastDays: 60 })));
    expect(store.writes.map((w) => w.generation)).toEqual([4]);
  });

  it("drops minimums for accounts that no longer exist, once accounts have loaded", async () => {
    store.raw = JSON.stringify(SAVED);
    await show([], false);
    expect(selections.debt.minimums).toEqual({ 7: "25", 8: "40" });
    expect(store.writes).toEqual([]);
    await show([account(7)], true);
    expect(selections.debt.minimums).toEqual({ 7: "25" });
    expect(written()).toEqual([{ ...SAVED, debt: { ...SAVED.debt, minimums: { 7: "25" } } }]);
  });

  it("drops them too when the accounts arrive before the saved choices", async () => {
    store.raw = JSON.stringify(SAVED);
    const release = holdRead();
    await show([account(8)]);
    expect(store.writes).toEqual([]);
    await release();
    expect(selections.debt.minimums).toEqual({ 8: "40" });
    expect(written()).toEqual([{ ...SAVED, debt: { ...SAVED.debt, minimums: { 8: "40" } } }]);
  });
});
