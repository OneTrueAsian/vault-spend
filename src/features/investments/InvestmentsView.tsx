import { FormEvent, useEffect, useMemo, useState } from "react";
import type { Account, AllocationTarget, Holding, PortfolioPoint } from "../../shared/lib/types";
import { allocationRows, driftStatus, targetsTotal } from "./allocation";
import { DonutChart, LineChart, fmtMoneyShort } from "../../shared/ui/charts";
import { formatAmount, formatDisplayDate, isValidDecimalString, shortMonthDay, toLocalIsoDate } from "../../shared/lib/format";
import { projectGoal } from "../../shared/lib/projections";
import { useAutoCancelDelete } from "../../shared/hooks/useAutoCancelDelete";
import { PinToDashboardButton } from "../../shared/ui/PinToDashboardButton";
import type { WidgetId } from "../../shared/lib/dashboardLayout";
import { StatDetailPanel } from "../../shared/ui/StatDetailPanel";
import { AccumulationSummaryCard } from "./AccumulationSection";
import { MenuSelect } from "../../shared/ui/MenuSelect";
import { HoldingImportDialog } from "./HoldingImportDialog";
import { categoryColor } from "../../shared/ui/categoryPalette";
import { sumMoney } from "../../shared/lib/money";
import { HelpLink } from "../../shared/ui/HelpLink";
import type { Tab } from "../../shared/native/appTypes";
import { PageTabs } from "../../shared/ui/PageTabs";
import { SegmentBar } from "../../shared/ui/SegmentBar";
import { PROJECTION_YEAR_OPTIONS, type ReportSelections } from "../../shared/lib/reportSelections";

export type InvestmentsTab = "holdings" | "mix" | "growth" | "money-in";

/** v9's Investments tabs, in v9's order. v9's "Retirement plan" tab is left out: production has no such feature (VS-31). */
export const INVESTMENTS_TABS: { id: InvestmentsTab; label: string }[] = [
  { id: "holdings", label: "Holdings" },
  { id: "mix", label: "Mix and targets" },
  { id: "growth", label: "Growth calculator" },
  { id: "money-in", label: "Money put in" },
];

/** Set when an account's Details page is opened from Money put in. That page's "← Investments" shows this page
 * again from scratch, so the next visit opens on Money put in (once) instead of Holdings. */
let returnToTab: InvestmentsTab | null = null;

function GoalProjectionCalculator({
  currentTotal,
  figures,
  onChangeFigures,
  onSaveAsGoal,
}: {
  currentTotal: number;
  figures: ReportSelections["goalProjection"];
  onChangeFigures: (change: Partial<ReportSelections["goalProjection"]>) => void;
  onSaveAsGoal: (name: string, targetAmount: string, targetDate: string) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [goalName, setGoalName] = useState("Investment goal");
  // Follows the portfolio total until the person types their own figure, so it
  // isn't stuck at 0.00 when the holdings finish loading after this mounts.
  const { startingBalance: typedStartingBalance, monthlyContribution, annualReturnPct, years } = figures;
  const startingBalance = typedStartingBalance ?? currentTotal.toFixed(2);

  const parsedStart = parseFloat(startingBalance) || 0;
  const parsedContribution = parseFloat(monthlyContribution) || 0;
  const parsedReturn = parseFloat(annualReturnPct) || 0;
  const points = projectGoal(parsedStart, parsedContribution, parsedReturn, years);
  const finalBalance = points[points.length - 1].balance;
  const totalContributed = parsedStart + parsedContribution * 12 * years;
  const totalGrowth = finalBalance - totalContributed;

  return (
    <div className="card">
      <div className="card-head">
        <span className="reports-section-title">Goal projection</span>
      </div>
      <p className="modal-message-secondary">
        A simple what-if calculator — not tied to your actual holdings beyond the starting balance suggestion.
        Assumes a constant monthly contribution and a constant annual return, compounded monthly.
      </p>
      <form className="labeled-field-form" onSubmit={(e) => e.preventDefault()}>
        <label className="labeled-field">
          <span className="labeled-field-label">Starting balance</span>
          <input value={startingBalance} onChange={(e) => onChangeFigures({ startingBalance: e.target.value })} placeholder="0.00" />
        </label>
        <label className="labeled-field">
          <span className="labeled-field-label">Monthly contribution</span>
          <input value={monthlyContribution} onChange={(e) => onChangeFigures({ monthlyContribution: e.target.value })} placeholder="0.00" />
        </label>
        <label className="labeled-field">
          <span className="labeled-field-label">Assumed annual return %</span>
          <input value={annualReturnPct} onChange={(e) => onChangeFigures({ annualReturnPct: e.target.value })} placeholder="7" />
        </label>
        <label className="labeled-field">
          <span className="labeled-field-label">Time horizon</span>
          <MenuSelect
            ariaLabel="Time horizon"
            value={String(years)}
            onChange={(v) => onChangeFigures({ years: Number(v) })}
            options={PROJECTION_YEAR_OPTIONS.map((y) => ({ value: String(y), label: `${y} years` }))}
          />
        </label>
      </form>

      <div className="stats">
        <div className="stat tint-purple">
          <span className="stat-value">{formatAmount(finalBalance.toFixed(2))}</span>
          <span className="stat-label">Projected in {years} years</span>
        </div>
        <div className="stat tint-blue">
          <span className="stat-value">{formatAmount(totalContributed.toFixed(2))}</span>
          <span className="stat-label">Total contributed</span>
        </div>
        <div className="stat tint-teal">
          <span className="stat-value">{formatAmount(totalGrowth.toFixed(2))}</span>
          <span className="stat-label">Projected growth</span>
        </div>
      </div>

      <LineChart points={points.map((p) => ({ label: `Yr ${p.year}`, value: p.balance }))} height={180} maxLabels={11} caption="Projected balance by year" />

      {saving ? (
        <form
          className="projection-goal-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!goalName.trim()) return;
            const target = new Date();
            target.setFullYear(target.getFullYear() + years);
            onSaveAsGoal(goalName.trim(), finalBalance.toFixed(2), toLocalIsoDate(target));
            setSaving(false);
          }}
        >
          <input
            className="text-input"
            autoFocus
            aria-label="Goal name"
            value={goalName}
            onChange={(e) => setGoalName(e.target.value)}
            data-projection-goal-name
          />
          <span className="modal-message-secondary">
            Target {formatAmount(finalBalance.toFixed(2))} in {years} years.
          </span>
          <button type="submit" disabled={!goalName.trim()} data-projection-goal-save>
            Save goal
          </button>
          <button type="button" className="modal-secondary" onClick={() => setSaving(false)}>
            Cancel
          </button>
          {/* VS-68: what the greyed-out Save goal is waiting for. */}
          {!goalName.trim() && <small className="field-problem" role="status" data-projection-goal-missing>Enter a goal name.</small>}
        </form>
      ) : (
        <button type="button" className="modal-secondary" onClick={() => setSaving(true)} data-projection-save-as-goal>
          Save as goal
        </button>
      )}
    </div>
  );
}

/** "Where I want to be": a target share for each asset class, and how far the
 * portfolio has drifted from it. Blank or 0 means no target for that class. */
function TargetAllocationCard({
  holdings,
  targets,
  onSave,
}: {
  holdings: Holding[];
  targets: AllocationTarget[];
  onSave: (targets: { assetClass: string; percent: string }[]) => void;
}) {
  const rows = allocationRows(holdings, targets);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [newClass, setNewClass] = useState("");
  const [newPercent, setNewPercent] = useState("");

  const shown = (assetClass: string, saved: number | null) => draft[assetClass] ?? (saved === null ? "" : String(saved));
  const draftTargets = rows.map((r) => ({ percent: shown(r.assetClass, r.targetPct) }));
  const total = targetsTotal(newClass.trim() && newPercent.trim() ? [...draftTargets, { percent: newPercent }] : draftTargets);

  function handleSave() {
    const list = rows.map((r) => ({ assetClass: r.assetClass, percent: shown(r.assetClass, r.targetPct).trim() || "0" }));
    if (newClass.trim() && newPercent.trim()) list.push({ assetClass: newClass.trim(), percent: newPercent.trim() });
    onSave(list);
    setDraft({});
    setNewClass("");
    setNewPercent("");
  }

  return (
    <div className="card" data-target-allocation>
      <div className="card-head">
        <span className="reports-section-title">Target allocation</span>
      </div>
      <p className="modal-message-secondary">
        Say how much of the portfolio you want in each asset class. Vault Spend shows how far each one has drifted, and
        flags any that are {DRIFT_TOLERANCE_TEXT} points or more off.
      </p>
      <div className="table-scroll">
      <table className="ledger">
        <thead>
          <tr>
            <th>Asset class</th>
            <th className="amount-col">Now</th>
            <th className="amount-col">Target %</th>
            <th>Drift</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const status = driftStatus(r.driftPoints);
            return (
              <tr key={r.assetClass}>
                <td>{r.assetClass}</td>
                <td className="amount-col">{r.currentPct.toFixed(1)}%</td>
                <td className="amount-col">
                  <input
                    className="target-input"
                    aria-label={`Target percent for ${r.assetClass}`}
                    data-target-input={r.assetClass}
                    value={shown(r.assetClass, r.targetPct)}
                    onChange={(e) => setDraft((d) => ({ ...d, [r.assetClass]: e.target.value }))}
                    placeholder="—"
                  />
                </td>
                <td data-drift={r.assetClass} data-drift-status={status}>
                  {r.driftPoints === null ? (
                    <span className="account-col">—</span>
                  ) : (
                    <span className={`drift-${status}`}>
                      {r.driftPoints > 0 ? "+" : ""}
                      {r.driftPoints.toFixed(1)} pts
                      {status === "over" ? " over" : status === "under" ? " under" : ""}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
          <tr>
            <td>
              <input
                className="target-input target-input-wide"
                aria-label="Another asset class"
                placeholder="Add a class…"
                value={newClass}
                onChange={(e) => setNewClass(e.target.value)}
              />
            </td>
            <td></td>
            <td className="amount-col">
              <input
                className="target-input"
                aria-label="Target percent for the new class"
                placeholder="%"
                value={newPercent}
                onChange={(e) => setNewPercent(e.target.value)}
              />
            </td>
            <td></td>
          </tr>
        </tbody>
      </table>
      </div>
      <div className="target-foot">
        <span className={total === 0 || Math.abs(total - 100) < 0.05 ? "modal-message-secondary" : "drift-over"} data-target-total>
          {total === 0 ? "No targets set." : `Targets add up to ${Number(total.toFixed(1))}%${Math.abs(total - 100) < 0.05 ? "." : " — they should total 100%."}`}
        </span>
        <button type="button" onClick={handleSave} data-save-targets>
          Save targets
        </button>
      </div>
    </div>
  );
}

const DRIFT_TOLERANCE_TEXT = "5";

function NewHoldingForm({
  accounts,
  onCreate,
  livePricesEnabled,
  onFetchQuote,
}: {
  accounts: Account[];
  onCreate: (
    accountId: number,
    symbol: string,
    name: string,
    shares: string,
    price: string,
    costBasis: string,
    assetClass: string | null,
  ) => void;
  livePricesEnabled: boolean;
  onFetchQuote: (symbol: string) => Promise<string | null>;
}) {
  const investmentAccounts = accounts.filter((a) => a.account_type === "investment");
  const [accountId, setAccountId] = useState<number | string>(investmentAccounts[0]?.id ?? "");
  const [symbol, setSymbol] = useState("");
  const [name, setName] = useState("");
  const [shares, setShares] = useState("");
  const [price, setPrice] = useState("");
  const [priceTouched, setPriceTouched] = useState(false);
  const [fetchingPrice, setFetchingPrice] = useState(false);
  const [costBasis, setCostBasis] = useState("");
  const [assetClass, setAssetClass] = useState("");
  const [open, setOpen] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);

  const sharesTrimmed = shares.trim();
  const priceTrimmed = price.trim();
  const costBasisTrimmed = costBasis.trim();

  const sharesError =
    sharesTrimmed === ""
      ? "Enter a number of shares."
      : !isValidDecimalString(sharesTrimmed)
        ? "That doesn't look like a number."
        : parseFloat(sharesTrimmed) <= 0
          ? "Shares must be greater than zero."
          : null;
  const priceError =
    priceTrimmed === ""
      ? "Enter a price."
      : !isValidDecimalString(priceTrimmed)
        ? "That doesn't look like a number."
        : parseFloat(priceTrimmed) <= 0
          ? "Price must be greater than zero."
          : null;
  const costBasisError =
    costBasisTrimmed === ""
      ? "Enter what you paid."
      : !isValidDecimalString(costBasisTrimmed)
        ? "That doesn't look like a number."
        : parseFloat(costBasisTrimmed) < 0
          ? "What you paid can't be negative."
          : null;
  const valid = accountId !== "" && symbol.trim() !== "" && !sharesError && !priceError && !costBasisError;
  // VS-49: what is stopping the greyed-out Save (the shares, price and paid boxes explain themselves once Save is tried).
  const missing = !symbol.trim() ? "Enter a symbol, like AAPL." : null;

  async function handleSymbolBlur() {
    const trimmed = symbol.trim();
    if (!livePricesEnabled || !trimmed || priceTouched) return;
    setFetchingPrice(true);
    try {
      const quote = await onFetchQuote(trimmed.toUpperCase());
      // The user may have started typing their own price while the lookup
      // was in flight — don't clobber it.
      if (quote && !priceTouched) setPrice(quote);
    } finally {
      setFetchingPrice(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitAttempted(true);
    if (!valid) return;
    onCreate(
      Number(accountId),
      symbol.trim().toUpperCase(),
      name.trim() || symbol.trim().toUpperCase(),
      sharesTrimmed,
      priceTrimmed,
      costBasisTrimmed,
      assetClass.trim() || null,
    );
    setSymbol("");
    setName("");
    setShares("");
    setPrice("");
    setPriceTouched(false);
    setCostBasis("");
    setAssetClass("");
    setSubmitAttempted(false);
    setOpen(false);
  }

  if (investmentAccounts.length === 0) {
    return (
      <p className="modal-message-secondary">
        Add an investment account on the Accounts page first, then add holdings here.
      </p>
    );
  }

  if (!open) {
    return <button onClick={() => setOpen(true)}>Add holding</button>;
  }

  return (
    <form className="labeled-field-form" onSubmit={handleSubmit}>
      <label className="labeled-field">
        <span className="labeled-field-label">Account</span>
        <MenuSelect
          ariaLabel="Account"
          value={String(accountId)}
          onChange={setAccountId}
          options={investmentAccounts.map((a) => ({ value: String(a.id), label: a.name }))}
        />
      </label>
      <label className="labeled-field">
        <span className="labeled-field-label">Symbol</span>
        <input
          value={symbol}
          onChange={(e) => setSymbol(e.target.value)}
          onBlur={handleSymbolBlur}
          placeholder="e.g. AAPL"
        />
      </label>
      <label className="labeled-field">
        <span className="labeled-field-label">Name (optional)</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Apple Inc." />
      </label>
      <label className="labeled-field">
        <span className="labeled-field-label">Shares</span>
        <input
          value={shares}
          onChange={(e) => setShares(e.target.value)}
          placeholder="0"
          aria-invalid={submitAttempted && sharesError !== null}
        />
        {submitAttempted && sharesError && <span className="field-error">{sharesError}</span>}
      </label>
      <label className="labeled-field">
        <span className="labeled-field-label">Price</span>
        <input
          value={price}
          onChange={(e) => {
            setPriceTouched(true);
            setPrice(e.target.value);
          }}
          placeholder={fetchingPrice ? "Fetching live price…" : "0.00"}
          aria-invalid={submitAttempted && priceError !== null}
        />
        {submitAttempted && priceError && <span className="field-error">{priceError}</span>}
      </label>
      <label className="labeled-field">
        <span className="labeled-field-label">What you paid ($)</span>
        <input
          value={costBasis}
          onChange={(e) => setCostBasis(e.target.value)}
          placeholder="0.00"
          aria-invalid={submitAttempted && costBasisError !== null}
        />
        {submitAttempted && costBasisError && <span className="field-error">{costBasisError}</span>}
      </label>
      <label className="labeled-field">
        <span className="labeled-field-label">Asset class (optional)</span>
        <input
          value={assetClass}
          onChange={(e) => setAssetClass(e.target.value)}
          placeholder="e.g. US Stocks"
        />
      </label>
      <button type="submit" style={{ alignSelf: "flex-end" }} disabled={missing !== null}>
        Save
      </button>
      <button type="button" className="modal-secondary" style={{ alignSelf: "flex-end" }} onClick={() => setOpen(false)}>
        Cancel
      </button>
      {missing && <small className="field-problem" role="status" data-holding-missing>{missing}</small>}
    </form>
  );
}

export function InvestmentsView({
  holdings,
  accounts,
  onCreate,
  onImportSaved,
  onUpdatePrice,
  onDelete,
  livePricesEnabled,
  onFetchQuote,
  layoutWidgets,
  onPinWidget,
  portfolioHistory,
  allocationTargets,
  onSetAllocationTargets,
  onSaveProjectionAsGoal,
  goalProjection,
  onSetGoalProjection,
  onOpenAccountDetail,
  onOpenHelp,
  onOpenAccounts,
  initialTab = "holdings",
}: {
  portfolioHistory: PortfolioPoint[];
  allocationTargets: AllocationTarget[];
  onSetAllocationTargets: (targets: { assetClass: string; percent: string }[]) => void;
  onSaveProjectionAsGoal: (name: string, targetAmount: string, targetDate: string) => void;
  /** The Growth calculator's saved figures. */
  goalProjection: ReportSelections["goalProjection"];
  onSetGoalProjection: (change: Partial<ReportSelections["goalProjection"]>) => void;
  /** Opens an investment account's Details page (its accumulation & projection). */
  onOpenAccountDetail: (accountId: number) => void;
  holdings: Holding[];
  accounts: Account[];
  onImportSaved: (count: number, account: string) => Promise<void>;
  onCreate: (
    accountId: number,
    symbol: string,
    name: string,
    shares: string,
    price: string,
    costBasis: string,
    assetClass: string | null,
  ) => void;
  onUpdatePrice: (id: number, price: string) => void;
  onDelete: (id: number) => void;
  livePricesEnabled: boolean;
  onFetchQuote: (symbol: string) => Promise<string | null>;
  layoutWidgets: WidgetId[];
  onPinWidget: (id: WidgetId) => void;
  /** Opens Help at this page's section (the ? beside the title). */
  onOpenHelp?: (tab: Tab) => void;
  onOpenAccounts?: () => void;
  /** The tab the page opens on (Holdings unless a link asks for another). */
  initialTab?: InvestmentsTab;
}) {
  const [startTab] = useState(() => returnToTab ?? initialTab);
  useEffect(() => {
    returnToTab = null;
  }, []);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<number | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  useAutoCancelDelete(confirmingDeleteId, () => setConfirmingDeleteId(null));
  const [editingPrice, setEditingPrice] = useState<{ id: number; value: string } | null>(null);
  const [expandedGainStat, setExpandedGainStat] = useState<"total" | "day" | null>(null);

  // Per-holding rows behind the "Total gain/loss" and "Today's gain/loss"
  // stat tiles below — same "click a stat, see what makes it up" pattern
  // as the Dashboard/Accounts tabs' own StatDetailPanel-backed tiles.
  // "Today's" is scoped to holdings that actually have a `day_gain_loss`
  // (a live quote today), matching `totalDayGain`'s own filter just below.
  const { totalGainRows, dayGainRows } = useMemo(
    () => ({
      totalGainRows: holdings.map((h) => ({ name: h.symbol, amount: parseFloat(h.gain_loss) })),
      dayGainRows: holdings
        .filter((h) => h.day_gain_loss !== null)
        .map((h) => ({ name: h.symbol, amount: parseFloat(h.day_gain_loss as string) })),
    }),
    [holdings],
  );

  const { totalValue, totalCost, totalGain, holdingsWithDayCount, totalDayGain, totalDayGainPct } = useMemo(() => {
    const totalValue = sumMoney(holdings.map((h) => h.value));
    const totalCost = sumMoney(holdings.map((h) => h.cost_basis));
    const holdingsWithDayData = holdings.filter((h) => h.day_gain_loss !== null);
    const totalDayGain = sumMoney(holdingsWithDayData.map((h) => h.day_gain_loss as string));
    const totalDayPrevValue = holdingsWithDayData.reduce(
      (s, h) => s + parseFloat(h.shares) * parseFloat(h.prev_close as string),
      0,
    );
    return {
      totalValue,
      totalCost,
      totalGain: totalValue - totalCost,
      holdingsWithDayCount: holdingsWithDayData.length,
      totalDayGain,
      totalDayGainPct: totalDayPrevValue !== 0 ? (totalDayGain / totalDayPrevValue) * 100 : null,
    };
  }, [holdings]);

  const byClass = new Map<string, number>();
  for (const h of holdings) {
    const key = h.asset_class ?? "Other";
    byClass.set(key, (byClass.get(key) ?? 0) + parseFloat(h.value));
  }
  const donutData = Array.from(byClass.entries()).map(([label, value], i) => ({
    label,
    value,
    color: categoryColor(i),
  }));

  function commitPriceEdit(id: number, value: string) {
    setEditingPrice(null);
    if (!value.trim()) return;
    onUpdatePrice(id, value.trim());
  }

  const byAccount = new Map<string, Holding[]>();
  for (const h of holdings) {
    const list = byAccount.get(h.account_name) ?? [];
    list.push(h);
    byAccount.set(h.account_name, list);
  }

  const hasInvestmentAccount = accounts.some((a) => a.account_type === "investment");
  const holdingForm = (
    <NewHoldingForm accounts={accounts} onCreate={onCreate} livePricesEnabled={livePricesEnabled} onFetchQuote={onFetchQuote} />
  );

  // "What your investments are in": the Allocation card's own per-class totals, order and colors, as one bar.
  const investedTotal = donutData.reduce((s, d) => s + d.value, 0);
  const mixCard = (
    <div className="card" data-investments-mix>
      <div className="card-head">
        <span className="reports-section-title">What your investments are in</span>
      </div>
      <p className="modal-message-secondary">Every holding, grouped by kind</p>
      {holdings.length === 0 ? (
        <>
          <div className="empty-state">
            <p>No holdings yet. {hasInvestmentAccount ? "Add a holding to see what your investments are in." : "Add an investment account first, then add holdings here."}</p>
            {!hasInvestmentAccount && onOpenAccounts && (
              <button type="button" className="modal-secondary" onClick={onOpenAccounts}>Go to Accounts</button>
            )}
          </div>
          {hasInvestmentAccount && holdingForm}
        </>
      ) : investedTotal <= 0 ? (
        <p className="empty-state">Your holdings don't have prices yet, so there's nothing to add up.</p>
      ) : (
        <>
          <SegmentBar
            rows={[{ segments: donutData.filter((d) => d.value > 0).map((d) => ({ label: d.label, amount: d.value, color: d.color })) }]}
            caption="Your investments, grouped by kind"
            details
            valuesToggle
          />
          {/* Nothing is written inside the bar, so every kind is listed here with its share. */}
          <ul className="chart-legend" style={{ listStyle: "none", padding: 0, margin: "12px 0 0" }} data-investments-mix-key>
            {donutData.map((d) => (
              <li className="chart-legend-item" key={d.label}>
                <span className="chart-legend-swatch" style={{ background: d.color }}></span>
                {d.label} <strong>{d.value > 0 && d.value / investedTotal < 0.005 ? "under 1%" : `${((d.value / investedTotal) * 100).toFixed(0)}%`}</strong>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );

  const panel = (tab: InvestmentsTab) => (
    <>
      {tab === "holdings" && (
        <>
      <div className="stats">
        <div className="stat tint-accent">
          <span className="stat-value">{formatAmount(totalValue.toFixed(2))}</span>
          <span className="stat-label">Portfolio value</span>
        </div>
        <div className="stat tint-blue">
          <span className="stat-value">{formatAmount(totalCost.toFixed(2))}</span>
          <span className="stat-label">What you paid</span>
        </div>
        <button
          type="button"
          className={
            expandedGainStat === "total" ? "stat tint-purple stat-clickable stat-expanded" : "stat tint-purple stat-clickable"
          }
          onClick={() => setExpandedGainStat((s) => (s === "total" ? null : "total"))}
        >
          <span className={totalGain < 0 ? "stat-value report-over-budget" : "stat-value"}>
            {totalGain > 0 ? "+" : ""}
            {formatAmount(totalGain.toFixed(2))}
          </span>
          <span className="stat-label">Total gain/loss</span>
        </button>
        <button
          type="button"
          className={
            expandedGainStat === "day" ? "stat tint-teal stat-clickable stat-expanded" : "stat tint-teal stat-clickable"
          }
          onClick={() => setExpandedGainStat((s) => (s === "day" ? null : "day"))}
        >
          {holdingsWithDayCount > 0 ? (
            <span className={totalDayGain < 0 ? "stat-value report-over-budget" : "stat-value"}>
              {totalDayGain > 0 ? "+" : ""}
              {formatAmount(totalDayGain.toFixed(2))}
            </span>
          ) : (
            <span className="stat-value stat-value-muted">—</span>
          )}
          <span className="stat-label">Today's gain/loss</span>
          {holdingsWithDayCount > 0 && totalDayGainPct !== null && (
            <span className={totalDayGainPct >= 0 ? "stat-delta up" : "stat-delta down"}>
              {totalDayGainPct >= 0 ? "▲" : "▼"} {Math.abs(totalDayGainPct).toFixed(2)}%
            </span>
          )}
          {holdingsWithDayCount > 0 && holdingsWithDayCount < holdings.length && (
            <span className="stat-delta">
              {holdingsWithDayCount} of {holdings.length} priced today
            </span>
          )}
        </button>
      </div>

      <StatDetailPanel
        isOpen={expandedGainStat !== null}
        title={expandedGainStat === "total" ? "Total gain/loss" : expandedGainStat === "day" ? "Today's gain/loss" : null}
        rows={expandedGainStat === "total" ? totalGainRows : expandedGainStat === "day" ? dayGainRows : null}
        emptyMessage="No holdings contribute to this yet."
        onClose={() => setExpandedGainStat(null)}
      />

        </>
      )}

      {/* The sections keep the old page's order; each shows only in its own tab. */}
      {tab === "mix" && donutData.length > 0 && (
        <div className="card">
          <div className="card-head">
            <span className="reports-section-title">Allocation</span>
            <PinToDashboardButton widgetId="allocation" layoutWidgets={layoutWidgets} onPin={onPinWidget} />
          </div>
          <div className="donut-with-legend">
            <DonutChart data={donutData} size={132} valuesToggle caption="Allocation" />
            <div>
              {donutData.map((d) => (
                <div className="chart-legend-item" key={d.label} style={{ marginBottom: 8 }}>
                  <span className="chart-legend-swatch" style={{ background: d.color }}></span>
                  {d.label}
                  <span className="account-col" style={{ marginLeft: "auto" }}>
                    {fmtMoneyShort(d.value)} ({totalValue ? ((d.value / totalValue) * 100).toFixed(0) : 0}%)
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === "holdings" && (
      <div className="card" data-portfolio-history={portfolioHistory.length}>
        <div className="card-head">
          <span className="reports-section-title">Portfolio value over time</span>
        </div>
        {portfolioHistory.length >= 2 ? (
          <LineChart points={portfolioHistory.map((p) => ({ label: shortMonthDay(p.date), value: parseFloat(p.value) }))} height={160} maxLabels={6} caption="Portfolio value over time" />
        ) : (
          <p className="modal-message-secondary">
            Vault Spend records your portfolio's value each day you open it or refresh prices, so this chart fills in as time passes
            {portfolioHistory.length === 1 ? ` (first point: ${formatAmount(portfolioHistory[0].value)} on ${formatDisplayDate(portfolioHistory[0].date)}).` : "."}
          </p>
        )}
      </div>
      )}

      {tab === "mix" && <TargetAllocationCard holdings={holdings} targets={allocationTargets} onSave={onSetAllocationTargets} />}

      {tab === "growth" && <GoalProjectionCalculator currentTotal={totalValue} figures={goalProjection} onChangeFigures={onSetGoalProjection} onSaveAsGoal={onSaveProjectionAsGoal} />}

      {/* The summary draws nothing without an investment account, so the tab says why instead of standing empty. */}
      {tab === "money-in" &&
        (hasInvestmentAccount ? (
          <AccumulationSummaryCard
            accounts={accounts}
            onOpenAccount={(id) => {
              returnToTab = "money-in";
              onOpenAccountDetail(id);
            }}
          />
        ) : (
          <p className="empty-state">No investment accounts yet. Add one on Accounts to see what you've put in and where it could grow.</p>
        ))}

      {tab === "holdings" && (
        <>
      {Array.from(byAccount.entries()).map(([accountName, accountHoldings]) => (
        <div key={accountName}>
          <h2 className="reports-section-title">{accountName}</h2>
          <div className="table-scroll">
          <table className="ledger">
            <thead>
              <tr>
                <th>Holding</th>
                <th className="amount-col">Shares</th>
                <th className="amount-col">Price</th>
                <th className="amount-col">Today</th>
                <th className="amount-col">Value</th>
                <th className="amount-col">% of portfolio</th>
                <th className="amount-col">Gain/Loss</th>
                <th className="actions-col"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {accountHoldings.map((h) => {
                const gain = parseFloat(h.gain_loss);
                const dayGain = h.day_gain_loss !== null ? parseFloat(h.day_gain_loss) : null;
                const dayPrevValue = h.prev_close !== null ? parseFloat(h.shares) * parseFloat(h.prev_close) : 0;
                const dayGainPct = dayGain !== null && dayPrevValue !== 0 ? (dayGain / dayPrevValue) * 100 : null;
                return (
                  <tr key={h.id}>
                    <td>
                      <div className="account-name-cell">{h.symbol}</div>
                      <span className="account-col">{h.name}</span>
                    </td>
                    <td className="amount-col">{h.shares}</td>
                    <td className="amount-col">
                      {editingPrice?.id === h.id ? (
                        <input
                          autoFocus
                          className="amount-edit-input"
                          value={editingPrice.value}
                          onChange={(e) => setEditingPrice({ id: h.id, value: e.target.value })}
                          onBlur={() => commitPriceEdit(h.id, editingPrice.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") commitPriceEdit(h.id, editingPrice.value);
                            if (e.key === "Escape") setEditingPrice(null);
                          }}
                        />
                      ) : (
                        <span
                          className="amount-editable"
                          title="Click to update the price"
                          onClick={() => setEditingPrice({ id: h.id, value: h.price })}
                        >
                          {formatAmount(h.price)}
                        </span>
                      )}
                    </td>
                    <td className={dayGain !== null && dayGain < 0 ? "amount-col report-over-budget" : "amount-col"}>
                      {dayGain !== null ? (
                        <>
                          {dayGain > 0 ? "+" : ""}
                          {formatAmount(h.day_gain_loss as string)}
                          {dayGainPct !== null && (
                            <>
                              <br />
                              <span className={dayGainPct >= 0 ? "stat-delta up" : "stat-delta down"}>
                                {dayGainPct >= 0 ? "▲" : "▼"} {Math.abs(dayGainPct).toFixed(2)}%
                              </span>
                            </>
                          )}
                        </>
                      ) : (
                        <span className="account-col">—</span>
                      )}
                    </td>
                    <td className="amount-col">{formatAmount(h.value)}</td>
                    <td className="amount-col" data-holding-share={h.symbol}>
                      {totalValue > 0 ? ((parseFloat(h.value) / totalValue) * 100).toFixed(1) : "0.0"}%
                    </td>
                    <td className={gain < 0 ? "amount-col report-over-budget" : "amount-col"}>
                      {gain > 0 ? "+" : ""}
                      {formatAmount(h.gain_loss)}
                    </td>
                    <td className="actions-col">
                      {confirmingDeleteId === h.id ? (
                        <span className="row-delete-confirm">
                          <button type="button" className="modal-secondary" onClick={() => setConfirmingDeleteId(null)}>
                            Cancel
                          </button>
                          <button type="button" className="btn-danger" onClick={() => onDelete(h.id)}>
                            Delete
                          </button>
                        </span>
                      ) : (
                        <button type="button" className="modal-secondary" onClick={() => setConfirmingDeleteId(h.id)}>
                          Delete
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        </div>
      ))}
      <button type="button" className="modal-secondary" onClick={() => setImportOpen(true)}>Import holdings</button>
      {importOpen && <HoldingImportDialog accounts={accounts} onClose={() => setImportOpen(false)} onSaved={onImportSaved} />}
      {holdings.length > 0 && holdingForm}
        </>
      )}
    </>
  );

  return (
    <div className="buckets-view">
      <div className="page-top">
        <div>
          <div className="view-title-row">
            <h1 className="view-title">Investments</h1>
            {onOpenHelp && <HelpLink tab="investments" onOpen={onOpenHelp} />}
          </div>
          <p className="view-sub">
            {byAccount.size} account{byAccount.size === 1 ? "" : "s"}, {holdings.length} holding
            {holdings.length === 1 ? "" : "s"}.
          </p>
        </div>
      </div>
      {mixCard}
      <PageTabs tabs={INVESTMENTS_TABS} initial={startTab} idPrefix="investments" label="Investment sections" render={panel} />
    </div>
  );
}
