import "./CashFlowCharts.css";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Account, BillAwareForecast, CashFlow, CategoryAmount, DebtPayoffPlan, YoyCashFlow } from "../../shared/lib/types";
import { lowestPoint } from "./lowestPoint";
import { BarChart, DonutChart, LineChart, fmtMoneyShort } from "../../shared/ui/charts";
import { formatAmount, formatDisplayDate } from "../../shared/lib/format";
import { forecastHint } from "./forecastNotes";
import { forecastChartPoints, forecastHorizons } from "./forecastChart";
import { DebtPayoffPlannerSection } from "./DebtPayoffPlanner";
import { PinToDashboardButton } from "../../shared/ui/PinToDashboardButton";
import type { WidgetId } from "../../shared/lib/dashboardLayout";
import { MenuSelect } from "../../shared/ui/MenuSelect";
import { CategorySpendDialog } from "../../shared/ui/CategorySpendDialog";
import { CATEGORY_COLORS } from "../../shared/ui/categoryPalette";
import { HelpLink } from "../../shared/ui/HelpLink";
import type { Tab } from "../../shared/native/appTypes";
import { PageTabs } from "../../shared/ui/PageTabs";
import { StackedRows, type StackedRow } from "../../shared/ui/StackedRows";
import { useFinancialRead } from "../../shared/hooks/useFinancialRead";
import { FinancialReadState } from "../../shared/native/FinancialReadState";
import type { ReportSnapshot } from "../../shared/native/financialContracts";
import { groupOf, owedAmount } from "../../shared/lib/accountGroups";
import type { ReportSelections } from "../../shared/lib/reportSelections";

export type CashFlowTab = "forecast" | "by-month" | "one-month" | "last-year" | "debt";

/** v9's Cash Flow tabs, in v9's order, plus the debt planner the owner kept on this page (VS-31). */
export const CASH_FLOW_TABS: { id: CashFlowTab; label: string }[] = [
  { id: "forecast", label: "Forecast" },
  { id: "by-month", label: "Month by month" },
  { id: "one-month", label: "Look at one month" },
  { id: "last-year", label: "Compared with last year" },
  { id: "debt", label: "Debt payoff" },
];

const monthName = (year: number, month: number, style: "short" | "long") =>
  new Date(year, month - 1, 1).toLocaleDateString("en-US", { month: style });
const monthKey = (m: { year: number; month: number }) => `${m.year}-${String(m.month).padStart(2, "0")}`;

/** The six calendar months ending with this one. */
function lastSixMonths(today: Date) {
  const to = { year: today.getFullYear(), month: today.getMonth() + 1 };
  const first = new Date(to.year, to.month - 6, 1);
  const from = { year: first.getFullYear(), month: first.getMonth() + 1 };
  return { from, to, key: `${monthKey(from)}..${monthKey(to)}` };
}

/** A row for every month in the report, even one with no spending: its segments are that month's
 * category cells, and its tick is what came in (the same income figure Month by month draws). Every
 * row stacks its categories in one order, largest over the six months first, as the legend lists them. */
function sixMonthRows(snapshot: ReportSnapshot): StackedRow[] {
  const totals = new Map<string, number>();
  for (const c of snapshot.cells) totals.set(c.category, (totals.get(c.category) ?? 0) + parseFloat(c.amount));
  const rank = (category: string) => totals.get(category) ?? 0;
  return snapshot.flow.months.map((m) => {
    const income = parseFloat(m.income);
    return {
      label: monthName(m.year, m.month, "short"),
      segments: snapshot.cells
        .filter((c) => c.month === monthKey(m))
        .map((c) => ({ category: c.category, amount: parseFloat(c.amount) }))
        .sort((a, b) => rank(b.category) - rank(a.category)),
      tick: income > 0 ? income : undefined,
    };
  });
}

/** "Six months at a glance": the same report read Reports uses, for the last six months. It reads
 * again whenever `refreshKey` changes; the page passes its own month figures, which App refetches
 * after every edit, so this card refreshes along with Month by month. */
function SixMonthsAtAGlance({ refreshKey, onOpenTransactionSetup }: { refreshKey: unknown; onOpenTransactionSetup?: () => void }) {
  const { from, to, key } = lastSixMonths(new Date());
  const reportRead = useFinancialRead<ReportSnapshot>();
  const loadReport = reportRead.refresh;
  const reload = () => loadReport(key, (client) => client.report(from.year, from.month, to.year, to.month));
  useEffect(() => {
    void reload().catch(() => {});
    // The range is determined by key; refreshKey additionally refreshes live edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, refreshKey, loadReport]);
  const snapshot = reportRead.data?.key === key ? reportRead.data.value : null;
  const state = reportRead.state?.key === key ? reportRead.state : null;

  return (
    <div className="card cashflow-six-months" data-cashflow-six-months>
      <div className="card-head">
        <span className="reports-section-title">Six months at a glance</span>
      </div>
      <p className="cashflow-six-months-sub">
        Each row is a month's spending; the tick is what came in. {monthName(to.year, to.month, "long")} isn't over yet.
      </p>
      {/* A refresh behind figures already showing stays quiet: App re-reads on every window, month or tab
          change, and a status line coming and going would push the tabs below up and down. */}
      <FinancialReadState
        label="Six-month totals"
        initial={!snapshot}
        loading={!snapshot && (state ? state.loading : true)}
        error={state?.error?.message ?? null}
        onRetry={() => void reload().catch(() => {})}
      />
      {snapshot && (
        <StackedRows
          rows={sixMonthRows(snapshot)}
          caption="Spending by category in each of the last six months, with what came in marked"
          tickLabel="What came in"
          emptyText="No income or spending in the last six months yet."
          valuesToggle
        />
      )}
      {snapshot && onOpenTransactionSetup && (
        <button type="button" className="modal-secondary" onClick={onOpenTransactionSetup}>Go to Transactions</button>
      )}
    </div>
  );
}

/** The Compared with last year tab. App only loads last year's figures while its compare flag is on,
 * so the first time this tab opens it turns the flag on (once, even if effects run twice) and
 * leaves it on. */
function TurnOnLastYear({ on, onToggle, children }: { on: boolean; onToggle: () => void; children: ReactNode }) {
  const asked = useRef(false);
  useEffect(() => {
    if (!on && !asked.current) {
      asked.current = true;
      onToggle();
    }
  }, [on, onToggle]);
  return <>{children}</>;
}

export function CashFlowView({
  cashFlow,
  range,
  onSetRange,
  compareLastYear,
  onToggleCompareLastYear,
  yoyCashFlow,
  onMonthClick,
  topCategoriesData,
  topCategoriesMonth,
  onSetTopCategoriesMonth,
  previousMonthCategorySpending,
  forecastData,
  forecastDays,
  onSetForecastDays,
  accounts,
  onSetAccountInterestRate,
  onCalculateDebtPayoff,
  onSetAccountExcludedFromDebtPayoff,
  debt,
  onSetDebt,
  layoutWidgets,
  onPinWidget,
  onOpenHelp,
  onOpenTransactionSetup,
  initialTab = "forecast",
}: {
  cashFlow: CashFlow | null;
  range: number;
  onSetRange: (months: number) => void;
  compareLastYear: boolean;
  onToggleCompareLastYear: () => void;
  yoyCashFlow: YoyCashFlow | null;
  /** Called with the (year, month) behind a clicked bar, "this year"'s
   * side of the pair when comparing to last year. */
  onMonthClick: (year: number, month: number) => void;
  /** "Top categories"/"Top merchants" below are scoped to one month at a
   * time (defaulting to the current month), independent of the bar
   * chart's own trailing-window range above. */
  topCategoriesData: CashFlow | null;
  topCategoriesMonth: { year: number; month: number };
  onSetTopCategoriesMonth: (year: number, month: number) => void;
  /** Uncapped per-category spend for the month right before
   * `topCategoriesMonth`, used only to compute each displayed category's
   * month-over-month trend. */
  previousMonthCategorySpending: CategoryAmount[];
  /** Projected daily cash balance for the next `forecastDays` days, based
   * on recurring items only — a separate what-if view, independent of the
   * bar chart's historical window above. */
  forecastData: BillAwareForecast | null;
  forecastDays: number;
  onSetForecastDays: (days: number) => void;
  accounts: Account[];
  onSetAccountInterestRate: (accountId: number, rate: string | null) => void;
  onCalculateDebtPayoff: (
    strategy: string,
    extraPayment: string,
    minimums: { accountId: number; minimumPayment: string }[],
  ) => Promise<DebtPayoffPlan | null>;
  onSetAccountExcludedFromDebtPayoff: (accountId: number, excluded: boolean) => void;
  /** The debt planner's saved choices (see DebtPayoffPlannerSection). */
  debt: ReportSelections["debt"];
  onSetDebt: (change: Partial<ReportSelections["debt"]>) => void;
  /** The Dashboard's current widget layout, and a way to add to it — powers
   * the "Pin to Dashboard" button next to Top merchants and, further down,
   * the Debt Payoff Planner. */
  layoutWidgets: WidgetId[];
  onPinWidget: (id: WidgetId) => void;
  /** Opens Help at this page's section (the ? beside the title). */
  onOpenHelp?: (tab: Tab) => void;
  onOpenTransactionSetup?: () => void;
  /** The tab the page opens on (Forecast unless a link asks for another). */
  initialTab?: CashFlowTab;
}) {
  const [selectedSpendCategory, setSelectedSpendCategory] = useState<string | null>(null);
  // Coming up's "Show all" holds for the forecast length it was clicked on; picking another length starts at 10 again.
  const [showAllEventsFor, setShowAllEventsFor] = useState<number | null>(null);
  const showAllEvents = showAllEventsFor === forecastDays;
  useEffect(() => setSelectedSpendCategory(null), [topCategoriesData]);

  if (!cashFlow) {
    return <p className="empty-state">Loading…</p>;
  }

  const totalIncome = parseFloat(cashFlow.total_income);
  const totalExpense = parseFloat(cashFlow.total_expense);
  const net = totalIncome - totalExpense;
  const savingsRate = totalIncome ? (net / totalIncome) * 100 : 0;

  // Each chart's bars stay index-aligned with its months, so a click on bar
  // `i` can resolve back to the real calendar month behind it (a "Jan"-style
  // label alone can't disambiguate which year, and in the comparison the
  // click always drills into "this year"'s side of the pair).
  const barData = cashFlow.months.map((m) => ({
    label: m.month_label,
    values: [
      { value: parseFloat(m.income), color: "var(--positive)", name: "Income" },
      { value: parseFloat(m.expense), color: "var(--negative)", name: "Expenses" },
    ],
  }));
  const yoyBarData = (yoyCashFlow?.current ?? []).map((m, i) => {
    const prior = yoyCashFlow?.prior_year[i];
    return {
      label: m.month_label,
      values: [
        { value: parseFloat(m.income) - parseFloat(m.expense), color: "var(--positive)", name: "This year" },
        {
          value: prior ? parseFloat(prior.income) - parseFloat(prior.expense) : 0,
          color: "var(--accent)",
          name: "Last year",
        },
      ],
    };
  });

  const hasActivity = (data: typeof barData) => data.some((month) => month.values.some((value) => value.value !== 0));
  const hasBarActivity = hasActivity(barData);
  const hasYoyActivity = hasActivity(yoyBarData);

  // Month-over-month trend per displayed category — "New" when it had no
  // spend at all the prior month (a percent change would be either
  // meaningless (0 -> 0) or a nonsensical infinite jump (0 -> something)).
  const previousMonthByCategory = new Map(previousMonthCategorySpending.map((c) => [c.category, parseFloat(c.amount)]));

  const donutData = (topCategoriesData?.top_categories ?? []).map((c, i) => {
    const current = parseFloat(c.amount);
    const previous = previousMonthByCategory.get(c.category) ?? 0;
    const trend: { pct: number; isNew: boolean } | null =
      previous > 0 ? { pct: ((current - previous) / previous) * 100, isNew: false } : current > 0 ? { pct: 0, isNew: true } : null;
    return {
      label: c.category,
      value: current,
      color: CATEGORY_COLORS[i % CATEGORY_COLORS.length],
      trend,
    };
  });

  // Same "total matches what the ring itself sums to" convention as the
  // Dashboard's own Spending by category donut.
  const donutTotal = donutData.reduce((s, d) => s + d.value, 0);

  const topMerchants = topCategoriesData?.top_merchants ?? [];
  const maxMerchant = topMerchants.length ? parseFloat(topMerchants[0].amount) : 1;

  // Year-to-date only: January of the current year through the current
  // month — never a past year, and never a future month that has no data
  // yet. Descending so the current month (the default) sorts first.
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonthNum = now.getMonth() + 1;
  const monthOptions = Array.from({ length: currentMonthNum }, (_, i) => currentMonthNum - i).map((month) => ({
    year: currentYear,
    month,
    label: new Date(currentYear, month - 1, 1).toLocaleDateString("en-US", { month: "long" }),
  }));
  // "Top categories" has no selector of its own — it follows the same
  // month picked in "Top merchants" below, so its header shows the
  // selection read-only rather than duplicating a second control.
  const selectedMonthLabel = monthOptions.find((o) => o.month === topCategoriesMonth.month)?.label ?? "";

  // The 3/6-month window is one setting shared by Month by month and Compared with last year.
  const rangePicker = (
    <div className="tabs">
      {[3, 6].map((m) => (
        <button
          key={m}
          className={range === m ? "tab-btn tab-btn-active" : "tab-btn"}
          onClick={() => onSetRange(m)}
        >
          {m} months
        </button>
      ))}
    </div>
  );

  const panel = (tab: CashFlowTab) => (
    <>
      {tab === "by-month" && (
        <>
          {rangePicker}

          <div className="card">
            <div className="card-head">
              <span className="reports-section-title">Income vs. expenses</span>
            </div>
            {hasBarActivity ? <BarChart
              data={barData}
              height={240}
              caption="Income and expenses by month"
              onBarClick={(i) => {
                const m = cashFlow.months[i];
                if (m) onMonthClick(m.year, m.month);
              }}
            /> : <p className="empty-state" role="status">No income or spending in this period.</p>}
            {hasBarActivity && <p className="chart-hint">Click a bar to see where that month's expenses went.</p>}
            <div className="chart-legend">
              <div className="chart-legend-item">
                <span className="chart-legend-swatch" style={{ background: "var(--positive)" }}></span>
                Income · {formatAmount(cashFlow.total_income)}
              </div>
              <div className="chart-legend-item">
                <span className="chart-legend-swatch" style={{ background: "var(--negative)" }}></span>
                Expenses · {formatAmount(cashFlow.total_expense)}
              </div>
              <div className="chart-legend-item" style={{ marginLeft: "auto", fontWeight: 700 }}>
                Net {formatAmount(net.toFixed(2))} ({savingsRate.toFixed(0)}% savings rate)
              </div>
            </div>
          </div>
        </>
      )}

      {tab === "last-year" && (
        <TurnOnLastYear on={compareLastYear} onToggle={onToggleCompareLastYear}>
          {rangePicker}

          <div className="card">
            <div className="card-head">
              <span className="reports-section-title">Net cash flow — this year vs. last year</span>
            </div>
            {!compareLastYear || !yoyCashFlow ? (
              <p className="empty-state">Loading…</p>
            ) : hasYoyActivity ? (
              <>
                <BarChart
                  data={yoyBarData}
                  height={240}
                  caption="Net cash flow by month, this year and last year"
                  onBarClick={(i) => {
                    const m = yoyCashFlow.current[i];
                    if (m) onMonthClick(m.year, m.month);
                  }}
                />
                <p className="chart-hint">Click a bar to see where that month's expenses went.</p>
              </>
            ) : (
              <p className="empty-state" role="status">No income or spending in this period.</p>
            )}
            {compareLastYear && yoyCashFlow && (
              <div className="chart-legend">
                <div className="chart-legend-item">
                  <span className="chart-legend-swatch" style={{ background: "var(--positive)" }}></span>
                  This year
                </div>
                <div className="chart-legend-item">
                  <span className="chart-legend-swatch" style={{ background: "var(--accent)" }}></span>
                  Last year
                </div>
              </div>
            )}
          </div>
        </TurnOnLastYear>
      )}

      {tab === "one-month" && (
          <div className="grid-2">
            <div className="card cashflow-category-card">
              <div className="card-head">
                <span className="reports-section-title">Top categories</span>
                <span className="account-col" title="Follows the month picked in Top merchants">
                  {selectedMonthLabel}
                </span>
              </div>
              <div className="cashflow-category-body">
                {!topCategoriesData ? (
                  <p className="empty-state">Loading…</p>
                ) : donutData.length > 0 ? (
                  <div className="donut-with-legend">
                    <DonutChart
                      data={donutData}
                      size={132}
                      center={{ value: fmtMoneyShort(donutTotal), label: selectedMonthLabel }}
                      onSelect={setSelectedSpendCategory}
                      valuesToggle
                      caption={`Top categories, ${selectedMonthLabel}`}
                    />
                    <div>
                      {donutData.map((d) => (
                        <button type="button" className="chart-legend-item chart-legend-button" key={d.label} style={{ marginBottom: 8 }} onClick={() => setSelectedSpendCategory(d.label)} aria-label={`Show ${d.label} spending, ${formatAmount(d.value.toFixed(2))}`}>
                          <span className="chart-legend-swatch" style={{ background: d.color }}></span>
                          {d.label}
                          <span className="account-col" style={{ marginLeft: "auto" }}>
                            {fmtMoneyShort(d.value)}
                          </span>
                          {d.trend && (
                            <span
                              className={
                                d.trend.isNew
                                  ? "category-trend category-trend-new"
                                  : d.trend.pct > 0
                                    ? "category-trend category-trend-up"
                                    : d.trend.pct < 0
                                      ? "category-trend category-trend-down"
                                      : "category-trend"
                              }
                              title="Vs. the prior month"
                            >
                              {d.trend.isNew ? "New" : `${d.trend.pct > 0 ? "▲" : d.trend.pct < 0 ? "▼" : "–"} ${Math.abs(d.trend.pct).toFixed(0)}%`}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="empty-state">No spending yet.</p>
                )}
                {selectedSpendCategory && <CategorySpendDialog category={selectedSpendCategory} year={topCategoriesMonth.year} month={topCategoriesMonth.month} onClose={() => setSelectedSpendCategory(null)} />}
              </div>
            </div>
            <div className="card">
              <div className="card-head">
                <span className="reports-section-title">Top merchants</span>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <MenuSelect
                    ariaLabel="Month for top merchants and categories"
                    value={String(topCategoriesMonth.month)}
                    onChange={(v) => {
                      setSelectedSpendCategory(null);
                      onSetTopCategoriesMonth(topCategoriesMonth.year, Number(v));
                    }}
                    options={monthOptions.map((opt) => ({ value: String(opt.month), label: opt.label }))}
                    title="Also changes the Top categories chart"
                    triggerClassName="month-select"
                  />
                  <PinToDashboardButton widgetId="top_merchants" layoutWidgets={layoutWidgets} onPin={onPinWidget} />
                </div>
              </div>
              {!topCategoriesData ? (
                <p className="empty-state">Loading…</p>
              ) : topMerchants.length > 0 ? (
                topMerchants.map((m) => (
                  <div key={m.description} style={{ marginBottom: 12 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12.5px", marginBottom: 5 }}>
                      <span style={{ fontWeight: 600 }}>{m.description}</span>
                      <span className="amount-col">{formatAmount(m.amount)}</span>
                    </div>
                    <div className="progress-track">
                      <div
                        className="progress-fill"
                        style={{ width: `${(parseFloat(m.amount) / maxMerchant) * 100}%` }}
                      />
                    </div>
                  </div>
                ))
              ) : (
                <p className="empty-state">No spending yet.</p>
              )}
            </div>
          </div>
      )}

      {tab === "forecast" && (
        <div className="card">
          <div className="card-head">
            <span className="reports-section-title">Forecast</span>
            <div className="tabs" style={{ marginBottom: 0 }}>
              {forecastHorizons(new Date()).map(({ label, days }) => (
                <button
                  key={label}
                  className={forecastDays === days ? "tab-btn tab-btn-active" : "tab-btn"}
                  onClick={() => onSetForecastDays(days)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {forecastData ? (
            <>
            <LineChart
              // Only about 8 of the 30-366 daily points are labelled (see forecastChartPoints).
              points={forecastChartPoints(forecastData.points)}
              height={200}
              caption="Projected balance by day"
            />
            {forecastData.uses_recurring && (() => {
              const low = lowestPoint(forecastData.points);
              return low ? (
                <p className="forecast-lowest" data-forecast-lowest>
                  Lowest balance: <strong>{formatAmount(low.balance.toFixed(2))}</strong> on {formatDisplayDate(low.date)}
                </p>
              ) : null;
            })()}
            {forecastData.events.length > 0 && (
              <div className="forecast-events">
                <span className="reports-section-title">Coming up</span>
                <ul>
                  {(showAllEvents ? forecastData.events : forecastData.events.slice(0, 10)).map((ev, i) => (
                    <li key={`${ev.date}-${ev.label}-${i}`}>
                      <span className="forecast-event-date">{formatDisplayDate(ev.date)}</span>
                      <span className="forecast-event-label">{ev.label}</span>
                      <span className={parseFloat(ev.amount) < 0 ? "forecast-event-amount neg" : "forecast-event-amount"}>
                        {formatAmount(ev.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
                {/* A long forecast has many bills; the rest are one click away, so a yearly one is not hidden (VS-45). */}
                {!showAllEvents && forecastData.events.length > 10 && (
                  <button type="button" className="recent-see-all" data-forecast-show-all onClick={() => setShowAllEventsFor(forecastDays)}>
                    Show all {forecastData.events.length}
                  </button>
                )}
              </div>
            )}
            </>
          ) : (
            <p className="empty-state">Loading…</p>
          )}
          <p className="chart-hint">{forecastHint(forecastData ?? null)}</p>
        </div>
      )}

      {/* The planner draws nothing without a debt, so the tab says why instead of standing empty. */}
      {tab === "debt" && !accounts.some((a) => ["credit", "loan"].includes(groupOf(a.account_type)) && owedAmount(a) > 0) && (
        <p className="empty-state">No credit cards or loans with money owed. Add one on Accounts to plan paying it off.</p>
      )}
      {tab === "debt" && (
        <DebtPayoffPlannerSection
          accounts={accounts}
          onSetAccountInterestRate={onSetAccountInterestRate}
          onCalculateDebtPayoff={onCalculateDebtPayoff}
          onSetAccountExcludedFromDebtPayoff={onSetAccountExcludedFromDebtPayoff}
          choices={debt}
          onChangeChoices={onSetDebt}
          layoutWidgets={layoutWidgets}
          onPinWidget={onPinWidget}
        />
      )}
    </>
  );

  return (
    <div className="reports-view">
      <div className="page-top">
        <div>
          <div className="view-title-row">
            <h1 className="view-title">Cash Flow</h1>
            {onOpenHelp && <HelpLink tab="cashflow" onOpen={onOpenHelp} />}
          </div>
          <p className="view-sub">Income vs. expenses, forecast, and payoff planning.</p>
        </div>
      </div>
      <SixMonthsAtAGlance refreshKey={cashFlow} onOpenTransactionSetup={onOpenTransactionSetup} />
      <PageTabs tabs={CASH_FLOW_TABS} initial={initialTab} idPrefix="cashflow" label="Cash Flow sections" render={panel} />
    </div>
  );
}
