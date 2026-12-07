import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useFinancialRead } from "../../shared/hooks/useFinancialRead";
import { FinancialReadState } from "../../shared/native/FinancialReadState";
import type { ReportSnapshot } from "../../shared/native/financialContracts";
import type { Account, FamilyMember, MonthTotal, Transaction, Asset } from "../../shared/lib/types";
import { LineChart } from "../../shared/ui/charts";
import { formatAmount, formatDisplayDate, toLocalIsoDate } from "../../shared/lib/format";
import { PinToDashboardButton } from "../../shared/ui/PinToDashboardButton";
import { ReportPrintActions } from "./ReportPrintActions";
import { savingsRateByMonth } from "./savingsRate";
import type { WidgetId } from "../../shared/lib/dashboardLayout";
import { netWorthByMember, spendingByMember } from "../../shared/lib/memberBreakdowns";
import {
  buildCategoryTable,
  inMonthRange,
  monthEndDate,
  monthHeading,
  monthKeys,
  monthStartDate,
  PRESET_LABELS,
  presetRange,
  yearlySummary,
  type RangePreset,
} from "../../shared/lib/reportRange";
import { buildSankeyData, layoutSankey, sankeyRibbonPath, spreadLabelPositions, type SankeyNode } from "../../shared/lib/sankey";
import { buildHeatmapWeeks, heatmapBucket, heatmapNeighbor, heatmapScaleMax, type DailyAmount } from "../../shared/ui/heatmap";
import { ScrollRegion } from "../../shared/ui/ScrollRegion";
import { ChartValues } from "../../shared/ui/ChartValues";
import { PageTabs } from "../../shared/ui/PageTabs";
import "./ReportsTabs.css";
import { CATEGORY_COLORS } from "../../shared/ui/categoryPalette";
import type { ReportDrill } from "./reportReturn";

/** Savings rate — (income − expenses) ÷ income — trended over the months of the
 * Reports range that have transactions (see `savingsRateByMonth`). Cash Flow's
 * "Income vs. expenses" chart shows one month's totals in dollars; this is the
 * trend those totals form over time, as a rate. The current month is still
 * filling in, so it is drawn as partial and labelled "so far". */
function SavingsRateTrendSection({ transactions, accounts, months, currentMonth, periodNote }: { transactions: Transaction[]; accounts: Account[]; months: string[]; currentMonth: string; periodNote: string | null }) {
  const points = savingsRateByMonth(transactions, accounts, months, currentMonth);
  const partial = points.length > 0 && points[points.length - 1].partial;

  return (
    <div className="card" data-report-savings>
      <div className="card-head">
        <span className="reports-section-title">Savings rate trend</span>
      </div>
      {points.length === 0 ? (
        <p className="empty-state">No income or spending in this range, so there is no savings rate to show.</p>
      ) : (
        <>
          <p className="modal-message-secondary">
            (Income − expenses) ÷ income, by month — a rate can go negative in a month spending outpaced income.
          </p>
          <LineChart points={points} height={180} formatValue={(v) => `${v.toFixed(0)}%`} caption="Savings rate by month" partialLast={partial} gapText="No income" />
          {partial && (
            <p className="modal-message-secondary">{periodNote}</p>
          )}
        </>
      )}
    </div>
  );
}

/** A table of name → amount, with each row's share of the total. Used for the
 * by-member and by-tag cuts. */
function BreakdownTable({
  title,
  dataKey,
  rows,
  emptyMessage,
}: {
  title: string;
  dataKey: string;
  rows: { name: string; amount: number }[];
  emptyMessage: string;
}) {
  const total = rows.reduce((s, r) => s + r.amount, 0);
  const sorted = [...rows].sort((a, b) => b.amount - a.amount);
  return (
    <div className="card" {...{ [`data-${dataKey}`]: "" }}>
      <div className="card-head">
        <span className="reports-section-title">{title}</span>
      </div>
      <table className="ledger">
        <thead>
          <tr>
            <th>Name</th>
            <th className="amount-col">Spent</th>
            <th className="amount-col">Share</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.name} data-breakdown-row={r.name}>
              <td>{r.name}</td>
              <td className="amount-col">{formatAmount(r.amount.toFixed(2))}</td>
              <td className="amount-col">{total > 0 ? `${((r.amount / total) * 100).toFixed(0)}%` : "—"}</td>
            </tr>
          ))}
          {sorted.length === 0 && (
            <tr>
              <td colSpan={3} className="empty-state">
                {emptyMessage}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

// Same palette CashFlowView/DashboardView use for their category donuts, so
// a category reads the same color everywhere it shows up on Reports.

// Sankey geometry, in viewBox units. The side margins hold the labels.
const SANKEY_MARGIN = { top: 20, right: 190, bottom: 6, left: 150 };
const SANKEY_INNER_WIDTH = 600;
const SANKEY_NODE_WIDTH = 14;
const SANKEY_NODE_PADDING = 8;
const SANKEY_MIN_HEIGHT = 240;
const SANKEY_ROW_HEIGHT = 28;
const SANKEY_LABEL_GAP = 16;

/** Keeps a long category name from running out of its label margin; the full
 * name is in the hidden figures table. */
function shortLabel(label: string, max = 15): string {
  return label.length > max ? `${label.slice(0, max - 1)}…` : label;
}

/** A node's fill color: the synthetic income/spending/leftover/shortfall/
 * other nodes each get a fixed theme color, and a real category cycles
 * through `CATEGORY_COLORS` in the same biggest-first order it's listed. */
function sankeyNodeColor(node: SankeyNode, categoryOrder: string[]): string {
  switch (node.id) {
    case "income":
      return "var(--accent)";
    case "shortfall":
      return "var(--negative)";
    case "spending":
      return "var(--accent-strong)";
    case "leftover":
      return "var(--positive)";
    case "other":
      return "var(--text-faint)";
    default: {
      const i = categoryOrder.indexOf(node.id);
      return CATEGORY_COLORS[Math.max(i, 0) % CATEGORY_COLORS.length];
    }
  }
}

/** Income → spending Sankey for the selected range: income (plus a
 * "Shortfall" flow when spending exceeds it) on the left, the biggest
 * spending categories on the right (the rest grouped as "Other"), and
 * either a "Left over" flow or a "Shortfall" one depending on which side
 * won. All layout math lives in `sankey.ts`, tested on its own — this
 * component only turns a `SankeyLayout` into SVG.
 *
 * Accessibility/privacy: the SVG carries only a plain-language
 * `aria-label` (no dollar figures, so nothing to leak through the
 * accessibility tree while Privacy mode is on) plus `aria-hidden` on the
 * decorative shapes; the actual numbers live in a table (hidden until Show values is pressed)
 * right below it, which is real DOM text `startPrivacyMask` can find and
 * mask like everywhere else. */
function SankeySection({ income, categoryTotals, loading, onOpenTransactionSetup }: {
  income: number;
  categoryTotals: { category: string; amount: number }[];
  loading: boolean;
  onOpenTransactionSetup?: () => void;
}) {
  const data = buildSankeyData(
    income,
    categoryTotals.map((c) => ({ label: c.category, amount: c.amount })),
  );
  const categoryOrder = [...categoryTotals]
    .sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category))
    .map((c) => `cat:${c.category}`);

  const columns = [...new Set(data.nodes.map((n) => n.column))].sort((a, b) => a - b);
  const maxInColumn = Math.max(1, ...columns.map((c) => data.nodes.filter((n) => n.column === c).length));
  const height = Math.max(SANKEY_MIN_HEIGHT, maxInColumn * SANKEY_ROW_HEIGHT);
  const layout = layoutSankey(data, SANKEY_INNER_WIDTH, height, SANKEY_NODE_WIDTH, SANKEY_NODE_PADDING);
  const nodeById = new Map(layout.nodes.map((n) => [n.id, n]));
  const nodeWidth = SANKEY_NODE_WIDTH;
  // The labels live inside the drawing (in the side margins), so they scale
  // with it and can never fall outside the SVG at any window width.
  const viewWidth = SANKEY_MARGIN.left + SANKEY_INNER_WIDTH + SANKEY_MARGIN.right;
  const viewHeight = SANKEY_MARGIN.top + height + SANKEY_MARGIN.bottom;
  // Thin bars sit closer together than a line of text is tall, so each side's
  // labels are nudged apart (only the outer columns carry a label beside the bar).
  const labelY = new Map<string, number>();
  for (const col of columns) {
    const colNodes = layout.nodes.filter((n) => n.column === col).sort((a, b) => a.y0 - b.y0);
    const ys = spreadLabelPositions(
      colNodes.map((n) => (n.y0 + n.y1) / 2),
      SANKEY_LABEL_GAP,
      SANKEY_LABEL_GAP / 2,
      height - SANKEY_LABEL_GAP / 2,
    );
    colNodes.forEach((n, i) => labelY.set(n.id, ys[i]));
  }
  const lastColumn = columns[columns.length - 1];

  return (
    <div className="card" data-report-sankey>
      <div className="card-head">
        <span className="reports-section-title">Income → spending</span>
      </div>
      {loading ? (
        <p className="empty-state">Loading…</p>
      ) : data.nodes.length === 0 ? (
        <div className="empty-state">
          <p>No income or spending in this range.</p>
          {onOpenTransactionSetup && <button type="button" className="modal-secondary" onClick={onOpenTransactionSetup}>Go to Transactions</button>}
        </div>
      ) : (
        <>
          <ScrollRegion className="table-scroll" label="Income to spending diagram">
            <svg
              className="sankey-svg"
              viewBox={`0 0 ${viewWidth} ${viewHeight}`}
              role="img"
              aria-label={`Diagram of income flowing to spending categories${data.leftover < 0 ? ", including a shortfall" : data.leftover > 0 ? ", with money left over" : ""}. Exact figures are in the table below.`}
            >
              <g aria-hidden="true" transform={`translate(${SANKEY_MARGIN.left},${SANKEY_MARGIN.top})`}>
                {layout.links.map((l, i) => {
                  const target = nodeById.get(l.target)!;
                  const color = sankeyNodeColor(data.nodes.find((n) => n.id === l.target)!, categoryOrder);
                  const source = nodeById.get(l.source)!;
                  return (
                    <path
                      key={i}
                      d={sankeyRibbonPath(source.x + nodeWidth, l.sy0, l.sy1, target.x, l.ty0, l.ty1)}
                      fill={color}
                      opacity={0.32}
                      stroke="none"
                    />
                  );
                })}
                {layout.nodes.map((n) => {
                  const isLeftmost = n.column === columns[0];
                  const isMiddle = !isLeftmost && n.column !== lastColumn;
                  const color = sankeyNodeColor(n, categoryOrder);
                  // Outer columns: the label sits beside the bar. The single middle
                  // "Total spending" bar (shortfall shape) has ribbons on both sides,
                  // so its label goes just above it instead.
                  const labelX = isMiddle ? n.x + nodeWidth / 2 : isLeftmost ? n.x - 8 : n.x + nodeWidth + 8;
                  const labelBaseline = isMiddle ? n.y0 - 7 : (labelY.get(n.id) ?? (n.y0 + n.y1) / 2);
                  return (
                    <g key={n.id}>
                      <rect x={n.x} y={n.y0} width={nodeWidth} height={Math.max(n.y1 - n.y0, 1)} fill={color} rx={2} />
                      <text x={labelX} y={labelBaseline} dominantBaseline="central" textAnchor={isMiddle ? "middle" : isLeftmost ? "end" : "start"} className="sankey-label">
                        {shortLabel(n.label)}{" "}
                        <tspan className="sankey-node-amount">{formatAmount(n.value.toFixed(2))}</tspan>
                      </text>
                    </g>
                  );
                })}
              </g>
            </svg>
          </ScrollRegion>
          <ChartValues label="income and spending flow">
            <table>
              <caption>Income and spending flow, in full dollar figures</caption>
              <thead>
                <tr>
                  <th>Flow</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {data.nodes.map((n) => (
                  <tr key={n.id}>
                    <td>{n.label}</td>
                    <td>{formatAmount(n.value.toFixed(2))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ChartValues>
        </>
      )}
    </div>
  );
}

const HEATMAP_BUCKET_COLORS = ["var(--surface-2)", "color-mix(in srgb, var(--accent) 25%, var(--surface))", "color-mix(in srgb, var(--accent) 50%, var(--surface))", "color-mix(in srgb, var(--accent) 75%, var(--surface))", "var(--accent)"];
const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Calendar-style daily-spend heatmap for the selected range: one cell per
 * day, color intensity scaled to that day's spending against the biggest
 * single day in the range. Grid layout comes from `heatmap.ts`.
 *
 * Accessibility/privacy: the grid is one Tab stop (the newest day, or the
 * last day moved to) and the arrow keys, Home and End move between days; each
 * day is a hoverable `<button>` without a dollar amount in its `aria-label` (just the date, so nothing
 * leaks through the accessibility tree under Privacy mode); the actual
 * total for the focused/hovered day is announced through a real, masked
 * text node in an `aria-live` status line, and every day's figure is also
 * listed in a table (hidden until Show values is pressed) for someone who'd rather
 * scan than tab through ~180 buttons one at a time. */
function DailySpendHeatmapSection({ daily, from, to, loading, active }: { daily: DailyAmount[]; from: string; to: string; loading: boolean; active: boolean }) {
  const [focused, setFocused] = useState<{ date: string; amount: number } | null>(null);
  const [stop, setStop] = useState<string | null>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const weeks = buildHeatmapWeeks(daily, from, to);
  const inRangeDays = weeks.flat().filter((d) => d.inRange);
  const max = heatmapScaleMax(inRangeDays.map((d) => d.amount));
  const hasSpending = inRangeDays.some((d) => d.amount > 0);
  // The one day in the grid that Tab reaches: the day last moved to, else the newest.
  const tabStop = inRangeDays.some((d) => d.date === stop) ? stop : (inRangeDays[inRangeDays.length - 1]?.date ?? null);

  const onDayKeyDown = (e: KeyboardEvent, date: string) => {
    const next = heatmapNeighbor(weeks, date, e.key);
    if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    if (next === null) return;
    setStop(next);
    frameRef.current?.querySelector<HTMLButtonElement>(`[data-heatmap-day="${next}"]`)?.focus();
  };

  // A long range is wider than the card and scrolls inside it; the newest weeks
  // matter most, so it opens scrolled to them (like a contribution graph). A hidden tab has no
  // width to scroll, so this runs again when the tab becomes the one showing.
  useEffect(() => {
    const frame = frameRef.current;
    if (frame && active) frame.scrollLeft = frame.scrollWidth;
  }, [from, to, loading, hasSpending, weeks.length, active]);

  return (
    <div className="card" data-report-heatmap>
      <div className="card-head">
        <span className="reports-section-title">Daily spending</span>
      </div>
      {loading ? (
        <p className="empty-state">Loading…</p>
      ) : !hasSpending ? (
        <p className="empty-state">No spending in this range.</p>
      ) : (
        <>
          <div className="table-scroll" ref={frameRef}>
            <div className="heatmap-grid" role="group" aria-label="Daily spending, one square per day. Use the arrow keys to move between days.">
              <div className="heatmap-weekday-col">
                {WEEKDAY_LABELS.map((w) => (
                  <div key={w} className="heatmap-weekday-label" aria-hidden="true">
                    {w}
                  </div>
                ))}
              </div>
              {weeks.map((week, wi) => (
                <div key={wi} className="heatmap-week-col">
                  {week.map((day) => {
                    const bucket = day.inRange ? heatmapBucket(day.amount, max) : -1;
                    const label = formatDisplayDate(day.date);
                    return (
                      <button
                        type="button"
                        key={day.date}
                        className="heatmap-cell"
                        disabled={!day.inRange}
                        tabIndex={day.date === tabStop ? 0 : -1}
                        onKeyDown={(e) => day.inRange && onDayKeyDown(e, day.date)}
                        data-heatmap-day={day.inRange ? day.date : undefined}
                        style={{ background: bucket >= 0 ? HEATMAP_BUCKET_COLORS[bucket] : "transparent" }}
                        aria-label={day.inRange ? label : undefined}
                        onMouseEnter={() => day.inRange && setFocused({ date: day.date, amount: day.amount })}
                        onFocus={() => {
                          if (!day.inRange) return;
                          setStop(day.date);
                          setFocused({ date: day.date, amount: day.amount });
                        }}
                        onMouseLeave={() => setFocused(null)}
                        onBlur={() => setFocused(null)}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          <p className="heatmap-status" aria-live="polite" data-heatmap-status>
            {focused
              ? `${formatDisplayDate(focused.date)}: ${formatAmount(focused.amount.toFixed(2))}`
              : "Hover over a day, or press Tab and use the arrow keys, to see its total."}
          </p>
          <div className="heatmap-legend" aria-hidden="true">
            <span>Less</span>
            {HEATMAP_BUCKET_COLORS.map((c, i) => (
              <span key={i} className="heatmap-legend-swatch" style={{ background: c }} />
            ))}
            <span>More</span>
          </div>
          <ChartValues label="daily spending">
            <table>
              <caption>Daily spending totals</caption>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Spent</th>
                </tr>
              </thead>
              <tbody>
                {inRangeDays.map((d) => (
                  <tr key={d.date}>
                    <td>{formatDisplayDate(d.date)}</td>
                    <td>{formatAmount(d.amount.toFixed(2))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ChartValues>
        </>
      )}
    </div>
  );
}

export type ReportsTab = "income" | "categories" | "daily" | "people" | "savings" | "years" | "comparisons";

export const REPORT_TABS: { id: ReportsTab; label: string }[] = [
  { id: "income", label: "Where income went" },
  { id: "categories", label: "Categories by month" },
  { id: "daily", label: "Daily spending" },
  { id: "people", label: "Tags and people" },
  { id: "savings", label: "Savings rate" },
  { id: "years", label: "Year by year" },
  { id: "comparisons", label: "Comparisons" },
];

/** The tabs that hold report sections, in the order they print. Comparisons is its own page. */
const SECTION_TABS = ["income", "categories", "daily", "people", "savings", "years"] as const;

/** Tells the hub which tab is showing (PageTabs keeps that to itself), so the report's controls can step aside for Comparisons. */
function ReportsTabWatch({ id, active, onActive, children }: { id: ReportsTab; active: boolean; onActive: (id: ReportsTab) => void; children: ReactNode }) {
  useEffect(() => {
    if (active) onActive(id);
  }, [active, id, onActive]);
  return <>{children}</>;
}

/** Reports: one date range drives everything on the page. The range, the summary and the output buttons sit above the
 * tabs; each section of the report is in one tab (Comparisons is its own page). A tab's sections mount when it is first
 * opened, so Print and Save as PDF mount every section for the length of the print (`reports-print-all`), whichever tabs
 * were opened. (Property & Valuables lives on Accounts and data import/export in Settings; this page is for reading
 * your numbers.) */
export function ReportsOverview({
  accounts,
  transactions,
  assets,
  familyMembers,
  onExportCsv,
  dataRevision = "",
  onPrint,
  onSavePdf,
  onOpenBudget,
  onOpenTransactionSetup,
  layoutWidgets,
  onPinWidget,
  initialTab = "income",
  initialPreset,
  preset: savedPreset,
  onSetPreset,
  onOpenTransactions,
  focusCategory,
  renderComparisons,
}: {
  accounts: Account[];
  transactions: Transaction[];
  assets: Asset[];
  familyMembers: FamilyMember[];
  onExportCsv: () => void;
  dataRevision?: string;
  onPrint: () => void | Promise<void>;
  /** Present where the app can write the PDF itself (Windows); see ReportPrintActions. */
  onSavePdf?: () => void | Promise<void>;
  onOpenBudget: () => void;
  onOpenTransactionSetup?: () => void;
  layoutWidgets: WidgetId[];
  onPinWidget: (id: WidgetId) => void;
  initialTab?: ReportsTab;
  /** The range to open on (coming back from Transactions), ahead of `preset` until another range is picked. */
  initialPreset?: RangePreset;
  /** The saved range, and where a newly picked one goes. */
  preset: RangePreset;
  onSetPreset: (preset: RangePreset) => void;
  /** Makes each Categories by month row open that category's transactions; left out, the rows are plain text. */
  onOpenTransactions?: (drill: ReportDrill) => void;
  /** The category row to put focus on once the report shows (coming back from Transactions). */
  focusCategory?: string;
  /** The Comparisons tab's page; `active` is whether it is showing. */
  renderComparisons: (active: boolean) => ReactNode;
}) {
  const [returnedTo, setReturnedTo] = useState(initialPreset);
  const preset = returnedTo ?? savedPreset;
  const setPreset = (next: RangePreset) => {
    setReturnedTo(undefined);
    onSetPreset(next);
  };
  const [tab, setTab] = useState<ReportsTab>(initialTab);
  const [printing, setPrinting] = useState(false);
  const today = new Date();
  const todayIso = toLocalIsoDate(today);
  const currentMonth = todayIso.slice(0, 7);
  const { from, to } = presetRange(preset, today);
  const months = monthKeys(from, to);
  const rangeKey = `${months[0]}..${months[months.length - 1]}`;
  const rangeEnd = monthEndDate(to);
  // The report queries whole months, including any entries dated later this month.
  const periodNote = rangeEnd.slice(0, 7) === currentMonth
    ? `${today.toLocaleDateString("en-US", { month: "long" })} is still in progress. Totals include entries dated through ${formatDisplayDate(rangeEnd, today)}.`
    : null;

  const reportRead = useFinancialRead<ReportSnapshot>();
  const loadReport = reportRead.refresh;
  const snapshot = reportRead.data?.key === rangeKey ? reportRead.data.value : null;
  const cells = snapshot?.cells ?? [];
  const flow = snapshot?.flow ?? null;
  const daily = (snapshot?.daily ?? []).map(d => ({ date: d.date, amount: parseFloat(d.amount) }));
  const loading = !snapshot;
  const hubRef = useRef<HTMLDivElement>(null);
  const focusedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!focusCategory || !snapshot || focusedFor.current === focusCategory) return;
    focusedFor.current = focusCategory;
    const row = [...(hubRef.current?.querySelectorAll<HTMLButtonElement>("button[data-report-category-open]") ?? [])].find((b) => b.dataset.reportCategoryOpen === focusCategory);
    (row ?? hubRef.current?.querySelector<HTMLButtonElement>("[data-reports-tab='categories']"))?.focus();
  }, [focusCategory, snapshot]);
  const refreshRange = () => loadReport(rangeKey, client => client.report(from.year, from.month, to.year, to.month));
  useEffect(() => {
    void loadReport(rangeKey, client => client.report(from.year, from.month, to.year, to.month)).catch(() => {});
    // Range endpoints are determined by rangeKey; revision additionally refreshes live edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeKey, dataRevision, loadReport]);

  // Ctrl+P and the system print window raise `beforeprint`; the buttons below cover the save-to-PDF path, which prints
  // without raising it. Either way the sections are mounted before the page is laid out for paper.
  const tabNow = useRef(tab);
  useEffect(() => {
    tabNow.current = tab;
  }, [tab]);
  useEffect(() => {
    const before = () => {
      if (tabNow.current !== "comparisons") flushSync(() => setPrinting(true));
    };
    const after = () => setPrinting(false);
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);
  /** Runs a print action with every section mounted, and unmounts them when it finishes (a save finishes later). */
  function withEverySection(action: () => void | Promise<void>) {
    flushSync(() => setPrinting(true));
    let result: void | Promise<void>;
    try {
      result = action();
    } catch (error) {
      setPrinting(false);
      throw error;
    }
    if (result && typeof result.then === "function") {
      const done = () => setPrinting(false);
      void result.then(done, done);
    } else {
      setPrinting(false);
    }
  }

  const income = flow ? parseFloat(flow.total_income) : 0;
  const spending = flow ? parseFloat(flow.total_expense) : 0;
  const net = income - spending;
  const savingsRate = income > 0 ? (net / income) * 100 : null;

  const table = buildCategoryTable(cells, months);
  const showYear = from.year !== to.year;
  const years = yearlySummary((flow?.months ?? []) as MonthTotal[]);
  const categoryTotals = table.rows.map((r) => ({ category: r.category, amount: r.total }));
  // The heatmap only ever shows days that have actually happened — a range
  // whose "to" month is the current one (every preset but "last month")
  // would otherwise pad out the rest of this month with meaningless zeros.
  const heatmapFrom = monthStartDate(from);
  const heatmapTo = [rangeEnd, todayIso].sort()[0];

  const inRange = transactions.filter((t) => inMonthRange(t.date, from, to));
  const memberRows = spendingByMember(inRange);
  const tagTotals = new Map<string, number>();
  for (const t of inRange) {
    const amount = parseFloat(t.amount);
    if (amount >= 0) continue;
    for (const tag of t.tags) tagTotals.set(tag, (tagTotals.get(tag) ?? 0) + Math.abs(amount));
  }
  const tagRows = Array.from(tagTotals, ([name, amount]) => ({ name, amount }));

  const netWorthByMemberRows = netWorthByMember(accounts, assets);

  /** One tab's sections. The tab and the print block draw from this one place, so a section can't be in one and not the other. */
  const sectionsFor = (id: (typeof SECTION_TABS)[number], active: boolean): ReactNode => {
    switch (id) {
      case "income":
        return <SankeySection income={income} categoryTotals={categoryTotals} loading={loading}
          onOpenTransactionSetup={!printing && transactions.length === 0 ? onOpenTransactionSetup : undefined} />;
      case "categories":
        return (
          <div className="card" data-report-table>
            <div className="card-head">
              <span className="reports-section-title">Where the money went, by category and month</span>
            </div>
            <ScrollRegion className="report-table-scroll" label="Spending by category and month table">
              <table className={months.length > 6 ? "ledger report-table report-table-wide" : "ledger report-table"}>
                <thead>
                  <tr>
                    <th>Category</th>
                    {months.map((m) => (
                      <th key={m} className="amount-col">
                        {monthHeading(m, showYear)}
                      </th>
                    ))}
                    <th className="amount-col">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((r) => (
                    <tr key={r.category} data-report-category={r.category}>
                      <td>
                        {onOpenTransactions && !printing ? (
                          <button
                            type="button"
                            className="category-link"
                            data-report-category-open={r.category}
                            aria-label={`See ${r.category} transactions`}
                            onClick={() => onOpenTransactions({ view: { tab: id, preset }, category: r.category, from: monthStartDate(from), to: monthEndDate(to) })}
                          >
                            {r.category}
                          </button>
                        ) : (
                          r.category
                        )}
                      </td>
                      {r.byMonth.map((v, i) => (
                        <td key={months[i]} className="amount-col">
                          {v > 0 ? formatAmount(v.toFixed(2)) : <span className="account-col">—</span>}
                        </td>
                      ))}
                      <td className="amount-col report-table-total" data-category-total>
                        {formatAmount(r.total.toFixed(2))}
                      </td>
                    </tr>
                  ))}
                  {table.rows.length === 0 && (
                    <tr>
                      <td colSpan={months.length + 2} className="empty-state">
                        {loading ? "Loading…" : "No spending in this range."}
                      </td>
                    </tr>
                  )}
                </tbody>
                {table.rows.length > 0 && (
                  <tfoot>
                    <tr className="report-table-foot" data-report-totals>
                      <td>Total</td>
                      {table.monthTotals.map((v, i) => (
                        <td key={months[i]} className="amount-col">
                          {formatAmount(v.toFixed(2))}
                        </td>
                      ))}
                      <td className="amount-col" data-grand-total>
                        {formatAmount(table.grandTotal.toFixed(2))}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </ScrollRegion>
          </div>
        );
      case "daily":
        return <DailySpendHeatmapSection daily={daily} from={heatmapFrom} to={heatmapTo} loading={loading} active={active} />;
      case "people":
        return (
          <>
            <div className="report-pair">
              <BreakdownTable
                title="Spending by member"
                dataKey="report-members"
                rows={memberRows}
                emptyMessage={familyMembers.length === 0 ? "Add family members (Household) to see this." : "No spending attributed to a member in this range."}
              />
              <BreakdownTable
                title="Spending by tag"
                dataKey="report-tags"
                rows={tagRows}
                emptyMessage="No tags used in this range — add some from Transactions."
              />
            </div>
            {familyMembers.length > 0 && (
              <div>
                <div className="card-head">
                  <h2 className="reports-section-title">Net Worth by Member</h2>
                  <span className="no-print">
                    <PinToDashboardButton widgetId="net_worth_by_member" layoutWidgets={layoutWidgets} onPin={onPinWidget} />
                  </span>
                </div>
                <table className="ledger">
                  <thead>
                    <tr>
                      <th>Member</th>
                      <th className="amount-col">Net Worth</th>
                    </tr>
                  </thead>
                  <tbody>
                    {netWorthByMemberRows.map((row) => (
                      <tr key={row.name}>
                        <td className="member-name-cell">{row.name}</td>
                        <td className="amount-col">{formatAmount(row.amount)}</td>
                      </tr>
                    ))}
                    {netWorthByMemberRows.length === 0 && (
                      <tr>
                        <td colSpan={2} className="empty-state">
                          Nothing to show yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </>
        );
      case "savings":
        return <SavingsRateTrendSection transactions={inRange} accounts={accounts} months={months} currentMonth={currentMonth} periodNote={periodNote} />;
      case "years":
        return (
          <div className="card" data-report-years>
            <div className="card-head">
              <span className="reports-section-title">Year by year</span>
            </div>
            <table className="ledger">
              <thead>
                <tr>
                  <th>Year</th>
                  <th className="amount-col">Income</th>
                  <th className="amount-col">Spending</th>
                  <th className="amount-col">Income minus spending</th>
                  <th className="amount-col">Savings rate</th>
                </tr>
              </thead>
              <tbody>
                {years.map((y) => {
                  const startMonth = y.year === from.year ? from.month : 1;
                  const endMonth = y.year === to.year ? to.month : 12;
                  const partialYear = startMonth !== 1 || endMonth !== 12 || (periodNote !== null && y.year === to.year);
                  const yearReference = new Date(y.year, 0, 1);
                  return (
                    <tr key={y.year} data-report-year={y.year}>
                      <td>
                        {y.year}
                        {partialYear && (
                          <div className="field-hint">
                            {formatDisplayDate(monthStartDate({ year: y.year, month: startMonth }), yearReference)}
                            {" – "}
                            {formatDisplayDate(monthEndDate({ year: y.year, month: endMonth }), yearReference)}
                          </div>
                        )}
                      </td>
                      <td className="amount-col">{formatAmount(y.income.toFixed(2))}</td>
                      <td className="amount-col">{formatAmount(y.expense.toFixed(2))}</td>
                      <td className={y.net < 0 ? "amount-col report-over-budget" : "amount-col"}>{formatAmount(y.net.toFixed(2))}</td>
                      <td className="amount-col">{y.savingsRate === null ? "No income" : `${y.savingsRate.toFixed(0)}%`}</td>
                    </tr>
                  );
                })}
                {years.length === 0 && (
                  <tr>
                    <td colSpan={5} className="empty-state">
                      {loading ? "Loading…" : "Nothing in this range."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        );
    }
  };

  const showTab = useCallback((id: ReportsTab) => setTab(id), []);

  return (
    <div ref={hubRef} className="reports-view" data-reports-hub data-report-range={rangeKey} data-printing={printing ? "" : undefined}>
      <div hidden={tab === "comparisons"} data-reports-controls>
        <div className="page-top">
          <div>
            <p className="view-sub" style={{ marginTop: 0 }}>
              {PRESET_LABELS[preset]}: {monthHeading(months[0], true)} – {monthHeading(months[months.length - 1], true)}.
            </p>
          </div>
          <ReportPrintActions
            onExportCsv={onExportCsv}
            onPrint={() => withEverySection(onPrint)}
            onSavePdf={onSavePdf ? () => withEverySection(onSavePdf) : undefined}
          />
        </div>

        <div className="view-toggle no-print" role="group" aria-label="Report range">
          {(Object.keys(PRESET_LABELS) as RangePreset[]).map((p) => (
            <button
              key={p}
              type="button"
              className={preset === p ? "view-toggle-active" : ""}
              onClick={() => setPreset(p)}
              data-range-preset={p}
            >
              {PRESET_LABELS[p]}
            </button>
          ))}
        </div>
        <FinancialReadState label="Report totals" initial={!snapshot} loading={reportRead.state?.key === rangeKey ? reportRead.state.loading : !snapshot} error={reportRead.state?.key === rangeKey ? reportRead.state.error?.message ?? null : null} onRetry={() => void refreshRange().catch(() => {})} />

        {snapshot && (
          <div className="stats" data-report-summary style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
            {periodNote && <p className="field-hint" style={{ gridColumn: "1 / -1", margin: 0 }}>{periodNote}</p>}
            <div className="stat tint-blue">
              <span className="stat-value" data-summary-income>
                {loading ? "…" : formatAmount(income.toFixed(2))}
              </span>
              <span className="stat-label">Income</span>
            </div>
            <div className="stat tint-red">
              <span className="stat-value" data-summary-spending>
                {loading ? "…" : formatAmount(spending.toFixed(2))}
              </span>
              <span className="stat-label">Spending</span>
            </div>
            <div className="stat tint-accent">
              <span className={net < 0 ? "stat-value report-over-budget" : "stat-value"} data-summary-net>
                {loading ? "…" : formatAmount(net.toFixed(2))}
              </span>
              <span className="stat-label">Income minus spending</span>
            </div>
            <div className="stat tint-teal">
              <span className="stat-value" data-summary-rate>
                {loading ? "…" : savingsRate === null ? "—" : `${savingsRate.toFixed(0)}%`}
              </span>
              <span className="stat-label">Savings rate</span>
              {savingsRate === null && <span className="stat-sub">No income in this period</span>}
            </div>
          </div>
        )}
      </div>

      <PageTabs
        tabs={REPORT_TABS}
        initial={initialTab}
        idPrefix="reports"
        label="Report sections"
        className="reports-tabs no-print"
        panelClassName="reports-panel"
        render={(id, active) => (
          <ReportsTabWatch id={id} active={active} onActive={showTab}>
            {id === "comparisons" ? renderComparisons(active) : snapshot ? sectionsFor(id, active) : null}
          </ReportsTabWatch>
        )}
      />

      {printing && snapshot && (
        <div className="reports-print-all">
          {SECTION_TABS.map((id) => (
            <div key={id} className="reports-print-section">
              {sectionsFor(id, true)}
            </div>
          ))}
        </div>
      )}

      {snapshot && (
        <div hidden={tab === "comparisons"}>
          <div className="card clickable-row" onClick={onOpenBudget} title="Go to the Budget tab">
            <span className="category-link">This month's budget →</span>
          </div>
        </div>
      )}
    </div>
  );
}
