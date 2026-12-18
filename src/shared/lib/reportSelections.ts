import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentGeneration, getProfileUiState, saveOwner, setProfileUiState } from "./profileUiState";
import { PRESET_LABELS, type RangePreset } from "./reportRange";
import type { Account } from "./types";

/** The choices made on report pages, kept per profile (VS-113). Only App reads and writes them; the pages get
 * values and setters. */
export type ReportSelections = {
  reportsPreset: RangePreset;
  cashFlowRange: number;
  compareLastYear: boolean;
  /** null = the current month. */
  topMerchantsMonth: { year: number; month: number } | null;
  forecastDays: number;
  debt: { strategy: string; extraPayment: string; minimums: Record<number, string> };
  goalProjection: { startingBalance: string | null; monthlyContribution: string; annualReturnPct: string; years: number };
};

export const DEFAULT_REPORT_SELECTIONS: ReportSelections = {
  reportsPreset: "last_6",
  cashFlowRange: 3,
  compareLastYear: false,
  topMerchantsMonth: null,
  forecastDays: 30,
  debt: { strategy: "snowball", extraPayment: "0", minimums: {} },
  goalProjection: { startingBalance: null, monthlyContribution: "0", annualReturnPct: "7", years: 20 },
};

/** The Growth calculator's time horizon choices. */
export const PROJECTION_YEAR_OPTIONS = [5, 10, 15, 20, 25, 30, 40];

type Fields = Record<string, unknown>;
const fields = (value: unknown): Fields => (value && typeof value === "object" ? (value as Fields) : {});
const text = (value: unknown, fallback: string) => (typeof value === "string" ? value : fallback);
const whole = (value: unknown, min: number, max: number): value is number =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max;

/** The saved value, with each field that cannot be used replaced by its default. */
export function parseReportSelections(raw: string | null): ReportSelections {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(raw ?? "null");
  } catch {
    // unreadable: every field falls back
  }
  const d = DEFAULT_REPORT_SELECTIONS;
  const saved = fields(parsed);
  const month = fields(saved.topMerchantsMonth);
  const debt = fields(saved.debt);
  const goal = fields(saved.goalProjection);
  return {
    reportsPreset: Object.keys(PRESET_LABELS).includes(saved.reportsPreset as string) ? (saved.reportsPreset as RangePreset) : d.reportsPreset,
    cashFlowRange: saved.cashFlowRange === 3 || saved.cashFlowRange === 6 ? saved.cashFlowRange : d.cashFlowRange,
    compareLastYear: typeof saved.compareLastYear === "boolean" ? saved.compareLastYear : d.compareLastYear,
    topMerchantsMonth: whole(month.year, 1, 9999) && whole(month.month, 1, 12) ? { year: month.year, month: month.month } : null,
    forecastDays: whole(saved.forecastDays, 1, 366) ? saved.forecastDays : d.forecastDays,
    debt: {
      strategy: debt.strategy === "snowball" || debt.strategy === "avalanche" ? debt.strategy : d.debt.strategy,
      extraPayment: text(debt.extraPayment, d.debt.extraPayment),
      minimums: Object.fromEntries(
        Object.entries(fields(debt.minimums)).filter((e): e is [string, string] => /^\d+$/.test(e[0]) && typeof e[1] === "string"),
      ),
    },
    goalProjection: {
      // An emptied box is not a figure: the calculator goes back to following the portfolio total.
      startingBalance: typeof goal.startingBalance === "string" && goal.startingBalance.trim() ? goal.startingBalance : null,
      monthlyContribution: text(goal.monthlyContribution, d.goalProjection.monthlyContribution),
      annualReturnPct: text(goal.annualReturnPct, d.goalProjection.annualReturnPct),
      years: PROJECTION_YEAR_OPTIONS.includes(goal.years as number) ? (goal.years as number) : d.goalProjection.years,
    },
  };
}

/** The month Top merchants shows. Its menu offers this year up to this month, so a saved month outside that
 * (last year's, after New Year) shows as the current month. */
export function topMerchantsMonthFor(saved: ReportSelections["topMerchantsMonth"], today: Date): { year: number; month: number } {
  const current = { year: today.getFullYear(), month: today.getMonth() + 1 };
  return saved && saved.year === current.year && saved.month <= current.month ? saved : current;
}

/** What to keep for a picked month: the current month is null, so the choice moves on when the month does. */
export function savedTopMerchantsMonth(year: number, month: number, today: Date): ReportSelections["topMerchantsMonth"] {
  return year === today.getFullYear() && month === today.getMonth() + 1 ? null : { year, month };
}

/** Throws when the read does; a missing or unusable value gives the defaults. */
export async function loadReportSelections(): Promise<ReportSelections> {
  return parseReportSelections(await getProfileUiState("report_selections"));
}

export async function saveReportSelections(s: ReportSelections, owner: Promise<number>): Promise<void> {
  try {
    const generation = await owner;
    await setProfileUiState("report_selections", JSON.stringify(s), generation);
  } catch {
    // per-viewer preference only — fine to skip if the save fails
  }
}

type Change = (current: ReportSelections) => ReportSelections;

/** Whether the saved choices are in yet. After "failed" the defaults stand in for them. */
export type ReportSelectionsStatus = "loading" | "loaded" | "failed";

/** App's copy of the saved choices. A change made before they have been read is applied again on top of them,
 * so it wins without replacing the others, and is only saved then. */
export function useReportSelections(accounts: Account[], accountsLoaded: boolean): [ReportSelections, (change: Change) => void, ReportSelectionsStatus] {
  const [selections, setSelections] = useState(DEFAULT_REPORT_SELECTIONS);
  const [status, setStatus] = useState<ReportSelectionsStatus>("loading");
  const latest = useRef(DEFAULT_REPORT_SELECTIONS);
  /** Changes waiting for the saved choices; null once they have been read. */
  const early = useRef<Change[] | null>([]);
  /** Set when the choices are loaded; see `saveOwner`. */
  const owner = useRef<Promise<number> | null>(null);

  useEffect(() => {
    let cancelled = false;
    const generation = getCurrentGeneration();
    const loaded = generation
      .catch(() => {})
      .then(loadReportSelections)
      .then(
        (saved) => ({ saved, readFailed: false }),
        () => ({ saved: DEFAULT_REPORT_SELECTIONS, readFailed: true }),
      );
    owner.current = saveOwner(generation, loaded);
    void loaded.then(({ saved, readFailed }) => {
      // App is gone (lock or profile switch): nothing may be written now.
      if (cancelled) return;
      const waiting = early.current ?? [];
      early.current = null;
      latest.current = waiting.reduce((s, change) => change(s), saved);
      setSelections(latest.current);
      setStatus(readFailed ? "failed" : "loaded");
      if (waiting.length > 0) void saveReportSelections(latest.current, owner.current!);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const change = useCallback((next: Change) => {
    latest.current = next(latest.current);
    setSelections(latest.current);
    if (early.current) early.current.push(next);
    else void saveReportSelections(latest.current, owner.current!);
  }, []);

  // A deleted account's minimum payment is dropped, once both the accounts and the saved choices are in.
  const { minimums } = selections.debt;
  useEffect(() => {
    if (!accountsLoaded || early.current) return;
    const ids = new Set(accounts.map((a) => String(a.id)));
    const kept = Object.entries(minimums).filter(([id]) => ids.has(id));
    if (kept.length === Object.keys(minimums).length) return;
    change((s) => ({ ...s, debt: { ...s.debt, minimums: Object.fromEntries(kept) } }));
  }, [accounts, accountsLoaded, minimums, change]);

  return [selections, change, status];
}
