import { pickableAccounts } from "../../shared/lib/hiddenAccounts";
import { FormEvent, RefObject, useLayoutEffect, useRef, useState } from "react";
import type { Account, FamilyMember, Recurring, RecurringCandidate, RecurringMatch, RecurringTotals } from "../../shared/lib/types";
import { formatAmount, formatDisplayDate, toLocalIsoDate } from "../../shared/lib/format";
import { amountTextProblem } from "../../shared/lib/amountProblem";
import { DateField } from "../../shared/ui/DateField";
import { fmtMoneyShort } from "../../shared/ui/charts";
import { useAutoCancelDelete } from "../../shared/hooks/useAutoCancelDelete";
import { CategoryIcon } from "../../shared/ui/icons";
import { CADENCE_OPTIONS, cadenceLabel } from "../../shared/lib/cadence";
import { MenuSelect } from "../../shared/ui/MenuSelect";
import { HelpLink } from "../../shared/ui/HelpLink";
import type { Tab } from "../../shared/native/appTypes";

/** The date `months` calendar months after `anchor`, keeping the anchor's own
 * day-of-month and clamping it into range only for a short month (Jan 31 + 1
 * month -> Feb 28/29, + 2 months -> Mar 31, not Mar 28). Counting from the anchor
 * rather than from the previous result is what stops a clamped day from sticking.
 * Same reasoning as the backend's `add_one_month` (core/src/store.rs),
 * reimplemented here since cadence projection is deliberately client-side and
 * self-contained (see `projectOccurrencesInMonth`'s doc comment). */
function addMonthsClamped(anchor: Date, months: number): Date {
  const daysInTarget = new Date(anchor.getFullYear(), anchor.getMonth() + months + 1, 0).getDate();
  return new Date(anchor.getFullYear(), anchor.getMonth() + months, Math.min(anchor.getDate(), daysInTarget));
}

/** The one-line "did the last one actually happen?" note under a due date. */
function matchNote(item: Recurring, match: RecurringMatch | undefined): { text: string; state: string } | null {
  if (!match || match.state === "unmatched" || match.state === "upcoming" || !match.last_due) return null;
  const isIncome = parseFloat(item.amount) >= 0;
  if (match.state === "paid") {
    return { state: "paid", text: `${isIncome ? "Received" : "Paid"} ${formatDisplayDate(match.last_paid_date ?? match.last_due)}` };
  }
  if (match.state === "pending") {
    return { state: "pending", text: `Due ${formatDisplayDate(match.last_due)} — not posted yet` };
  }
  return { state: "missed", text: `No charge for ${formatDisplayDate(match.last_due)}` };
}

function nthOccurrence(anchor: Date, cadence: string, n: number): Date {
  switch (cadence) {
    case "weekly":
      return new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + 7 * n);
    case "biweekly":
      return new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + 14 * n);
    case "monthly":
      return addMonthsClamped(anchor, n);
    case "annual":
      return addMonthsClamped(anchor, 12 * n);
    default:
      // Unrecognized cadence string (`Recurring.cadence` is plain
      // `string`, not a literal union — see types.ts) — fall back to
      // monthly rather than looping forever or crashing.
      return addMonthsClamped(anchor, n);
  }
}

/** A single item's cost normalized onto a common monthly footing, purely
 * for sorting/display in the Audit table below — mirrors
 * `Store::monthly_multiplier` (core/src/store.rs) exactly, but this one
 * row at a time is a trivial enough calculation that it doesn't need a
 * backend round-trip, same reasoning as `nthOccurrence`'s own cadence math
 * just above. The *aggregate* totals (the numbers that actually need to
 * add up correctly) come from the backend's `recurring_totals` instead —
 * see that method's doc comment for why summing this client-side used to
 * be a real, silent bug. */
function normalizedMonthlyCost(item: { amount: string; cadence: string }): number {
  const amount = parseFloat(item.amount);
  const multiplier =
    item.cadence === "weekly" ? 52 / 12 : item.cadence === "biweekly" ? 26 / 12 : item.cadence === "annual" ? 1 / 12 : 1;
  return Math.abs(amount) * multiplier;
}

/** Every date `item` actually lands on within `year`/`month` (1-12),
 * walking forward from `anchor_date` by cadence step — pure and
 * self-contained (no backend round-trip) since `next_date` alone only
 * carries the *next single* occurrence, not every occurrence in an
 * arbitrary displayed month. Usually one date for monthly/annual items,
 * possibly several for weekly/biweekly ones. Capped at 2000 steps as a
 * safety net against a runaway loop; a real anchor/cadence pair never
 * comes close (a 10-year-old weekly item is ~520 steps to "now"). */
export function projectOccurrencesInMonth(item: { anchor_date: string; cadence: string }, year: number, month: number): string[] {
  const [ay, am, ad] = item.anchor_date.split("-").map(Number);
  const anchor = new Date(ay, am - 1, ad);
  let current = anchor;
  const targetStart = new Date(year, month - 1, 1);
  const targetEnd = new Date(year, month, 0);
  if (current > targetEnd) return [];

  const occurrences: string[] = [];
  let steps = 0;
  while (current <= targetEnd && steps < 2000) {
    if (current >= targetStart) occurrences.push(toLocalIsoDate(current));
    steps++;
    current = nthOccurrence(anchor, item.cadence, steps);
  }
  return occurrences;
}

/** A recurring charge whose posted price differs from the amount on file. */
type SuggestedPriceChange = {
  recurring: Recurring;
  from: string;
  to: string;
  pendingAction?: "ignore" | "update";
  onIgnore: () => void;
  onUpdate: () => void;
};

function SuggestedRecurringSection({
  candidates,
  priceChanges,
  categoryIconMap,
  onAdd,
  onDismiss,
  pageTitle,
}: {
  candidates: RecurringCandidate[];
  priceChanges: SuggestedPriceChange[];
  /** Where focus goes when the last suggestion is resolved and the section is gone. */
  pageTitle: RefObject<HTMLElement | null>;
  categoryIconMap: Record<string, string | null>;
  onAdd: (candidate: RecurringCandidate) => void;
  onDismiss: (candidate: RecurringCandidate) => void;
}) {
  const priceChangesHeading = useRef<HTMLHeadingElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const candidatesHeading = useRef<HTMLHeadingElement>(null);
  const shownPriceIds = useRef<number[]>([]);
  const priceIds = priceChanges.map((p) => p.recurring.id);
  // Ignore and Update remove their row, which would drop keyboard focus to the page body.
  // When a price change disappears and focus was lost with it, hand focus on to the next one.
  useLayoutEffect(() => {
    const before = shownPriceIds.current;
    shownPriceIds.current = priceIds;
    const removedAt = before.findIndex((id) => !priceIds.includes(id));
    const active = document.activeElement;
    if (removedAt < 0 || (active && active !== document.body && active.isConnected)) return;
    const rows = card.current?.querySelectorAll<HTMLElement>("[data-suggested-price-change]");
    const next = rows && rows.length > 0 ? rows[Math.min(removedAt, rows.length - 1)].querySelector<HTMLElement>("button:not(:disabled)") : null;
    (next ?? candidatesHeading.current ?? pageTitle.current)?.focus();
  }, [priceIds.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps
  if (candidates.length === 0 && priceChanges.length === 0) return null;

  return (
    <>
      {priceChanges.length > 0 && (
        <div className="price-alert" data-price-alerts>
          <span role="status">
            <strong>{priceChanges.length} price {priceChanges.length === 1 ? "change" : "changes"} to review</strong>
          </span>
          <button
            type="button"
            className="modal-secondary"
            aria-controls="recurring-price-changes"
            onClick={() => priceChangesHeading.current?.focus()}
          >
            Review price changes
          </button>
        </div>
      )}
      <div className="card" ref={card}>
        <div className="card-head">
          <h2 className="reports-section-title">Suggested</h2>
        </div>
        {priceChanges.length > 0 && (
          <h3 className="suggested-group-title" id="recurring-price-changes" ref={priceChangesHeading} tabIndex={-1}>
            Price changes
          </h3>
        )}
        {priceChanges.map((p) => {
          const from = formatAmount(Math.abs(parseFloat(p.from)));
          const to = formatAmount(Math.abs(parseFloat(p.to)));
          return (
            <div className="suggested-row" key={`price-${p.recurring.id}`} data-suggested-price-change={p.recurring.merchant}>
              <span className="row-icon-badge">
                <CategoryIcon category={p.recurring.category} iconKey={p.recurring.category ? categoryIconMap[p.recurring.category] : null} />
              </span>
              <div className="suggested-info">
                <div className="suggested-name">{p.recurring.merchant}</div>
                <div className="suggested-meta">
                  Price changed from <span className="suggested-price">{from}</span> to <span className="suggested-price">{to}</span>
                </div>
              </div>
              <div className="suggested-actions">
                <button
                  type="button"
                  className="modal-secondary btn-sm"
                  disabled={p.pendingAction !== undefined}
                  title="Keep the current amount and stop suggesting this change"
                  onClick={p.onIgnore}
                >
                  {p.pendingAction === "ignore" ? "Ignoring…" : "Ignore"}
                </button>
                <button type="button" className="btn-sm" disabled={p.pendingAction !== undefined} onClick={p.onUpdate}>
                  {p.pendingAction === "update" ? "Updating…" : `Update to ${to}`}
                </button>
              </div>
            </div>
          );
        })}
        {candidates.length > 0 && (
          <>
            <h3 className="suggested-group-title" ref={candidatesHeading} tabIndex={-1}>New recurring suggestions</h3>
            <p className="modal-message-secondary">These payments repeat in your transactions and aren’t on your recurring list yet.</p>
          </>
        )}
        {candidates.map((c) => (
          <div className="suggested-row" key={`${c.merchant}|${c.amount}|${c.cadence}`}>
            <span className="row-icon-badge">
              <CategoryIcon category={c.category} iconKey={c.category ? categoryIconMap[c.category] : null} />
            </span>
            <div className="suggested-info">
              <div className="suggested-name">{c.merchant}</div>
              <div className="suggested-meta">
                {cadenceLabel(c.cadence)} · seen {c.occurrence_count} times
                {c.category && ` · ${c.category}`}
              </div>
            </div>
            <span className="suggested-amt">{formatAmount(c.amount)}</span>
            <div className="suggested-actions">
              <button type="button" className="modal-secondary btn-sm" onClick={() => onDismiss(c)}>
                Dismiss
              </button>
              <button type="button" className="btn-sm" onClick={() => onAdd(c)}>
                Add
              </button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function NewRecurringForm({
  accounts,
  familyMembers,
  onCreate,
}: {
  accounts: Account[];
  familyMembers: FamilyMember[];
  onCreate: (
    merchant: string,
    category: string | null,
    amount: string,
    cadence: string,
    anchorDate: string,
    accountId: number | null,
    memberId: number | null,
  ) => void;
}) {
  const [merchant, setMerchant] = useState("");
  const [amount, setAmount] = useState("");
  const [cadence, setCadence] = useState("monthly");
  const [anchorDate, setAnchorDate] = useState("");
  const [accountId, setAccountId] = useState("");
  const [memberId, setMemberId] = useState("");
  const [open, setOpen] = useState(false);
  const [dateUsable, setDateUsable] = useState(true);
  // VS-68: the first thing stopping Save, said beside it (the same wording as the edit row, VS-49).
  const missing = !merchant.trim()
    ? "Enter a name."
    : !amount.trim()
      ? "Enter an amount."
      : amountTextProblem(amount) ?? (anchorDate === "" || !dateUsable ? "Enter the whole next due date." : null);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (missing !== null) return;
    onCreate(
      merchant.trim(),
      null,
      amount.trim(),
      cadence,
      anchorDate,
      accountId ? Number(accountId) : null,
      memberId ? Number(memberId) : null,
    );
    setMerchant("");
    setAmount("");
    setAnchorDate("");
    setAccountId("");
    setMemberId("");
    setOpen(false);
  }

  if (!open) {
    return <button onClick={() => setOpen(true)}>Add recurring</button>;
  }

  return (
    <form className="bucket-new-form" onSubmit={handleSubmit}>
      <input
        autoFocus
        value={merchant}
        onChange={(e) => setMerchant(e.target.value)}
        placeholder='e.g. "Netflix"'
      />
      <input
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        placeholder="Amount (negative = bill)"
        aria-invalid={amountTextProblem(amount) !== null}
      />
      <MenuSelect
        ariaLabel="Cadence"
        value={cadence}
        onChange={setCadence}
        options={CADENCE_OPTIONS.map((c) => ({ value: c, label: cadenceLabel(c) }))}
        fill
      />
      <DateField value={anchorDate} onChange={setAnchorDate} onValidityChange={setDateUsable} ariaLabel="Next due date" placeholder="Next due date" title="Next due date" required />
      <MenuSelect
        ariaLabel="Linked account"
        value={accountId}
        onChange={setAccountId}
        options={[
          { value: "", label: "No linked account" },
          ...pickableAccounts(accounts, accountId).map((a) => ({ value: String(a.id), label: a.name })),
        ]}
        fill
      />
      {familyMembers.length > 0 && (
        <MenuSelect
          ariaLabel="Family member"
          value={memberId}
          onChange={setMemberId}
          options={[
            { value: "", label: "Unassigned" },
            ...familyMembers.map((m) => ({ value: String(m.id), label: m.name })),
          ]}
          fill
        />
      )}
      <button type="submit" disabled={missing !== null}>
        Save
      </button>
      <button type="button" className="modal-secondary" onClick={() => setOpen(false)}>
        Cancel
      </button>
      {missing && <small className="field-problem" role="status" data-recurring-add-missing>{missing}</small>}
    </form>
  );
}

function EditRecurringRow({
  item,
  accounts,
  familyMembers,
  onSave,
  onCancel,
}: {
  item: Recurring;
  accounts: Account[];
  familyMembers: FamilyMember[];
  onSave: (
    merchant: string,
    category: string | null,
    amount: string,
    cadence: string,
    anchorDate: string,
    accountId: number | null,
    memberId: number | null,
  ) => void;
  onCancel: () => void;
}) {
  const [merchant, setMerchant] = useState(item.merchant);
  const [amount, setAmount] = useState(item.amount);
  const [cadence, setCadence] = useState(item.cadence);
  const [anchorDate, setAnchorDate] = useState(item.anchor_date);
  const [dateUsable, setDateUsable] = useState(true);
  const [accountId, setAccountId] = useState(item.account_id !== null ? String(item.account_id) : "");
  const [memberId, setMemberId] = useState(item.member_id !== null ? String(item.member_id) : "");

  // VS-49: the first thing stopping Save, said beside it instead of only greying it out.
  const missing = !merchant.trim()
    ? "Enter a name."
    : !amount.trim()
      ? "Enter an amount."
      : amountTextProblem(amount) ?? (anchorDate === "" || !dateUsable ? "Enter the whole next due date." : null);
  const valid = missing === null;

  function handleSave() {
    if (!valid) return;
    onSave(
      merchant.trim(),
      item.category,
      amount.trim(),
      cadence,
      anchorDate,
      accountId ? Number(accountId) : null,
      memberId ? Number(memberId) : null,
    );
  }

  return (
    <tr>
      <td>
        <input autoFocus className="row-edit-input" value={merchant} onChange={(e) => setMerchant(e.target.value)} />
        {familyMembers.length > 0 && (
          <MenuSelect
            ariaLabel="Family member"
            value={memberId}
            onChange={setMemberId}
            options={[
              { value: "", label: "Unassigned" },
              ...familyMembers.map((m) => ({ value: String(m.id), label: m.name })),
            ]}
            triggerClassName="row-edit-input"
          />
        )}
      </td>
      <td>
        <MenuSelect
          ariaLabel="Linked account"
          value={accountId}
          onChange={setAccountId}
          options={[
            { value: "", label: "No linked account" },
            ...pickableAccounts(accounts, accountId).map((a) => ({ value: String(a.id), label: a.name })),
          ]}
          triggerClassName="row-edit-input"
        />
      </td>
      <td>
        <MenuSelect
          ariaLabel="Cadence"
          value={cadence}
          onChange={setCadence}
          options={CADENCE_OPTIONS.map((c) => ({ value: c, label: cadenceLabel(c) }))}
          triggerClassName="row-edit-input"
        />
      </td>
      <td>
        <DateField
          className="row-edit-input"
          value={anchorDate}
          onChange={setAnchorDate}
          ariaLabel="Next due date"
          title="Next due date"
          required
          onValidityChange={setDateUsable}
        />
      </td>
      <td className="amount-col">
        <input className="amount-edit-input" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </td>
      <td className="account-col">—</td>
      <td className="actions-col">
        <span className="row-delete-confirm">
          <button type="button" className="modal-secondary" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" onClick={handleSave} disabled={!valid}>
            Save
          </button>
        </span>
        {missing && <small className="field-problem" role="status" data-recurring-missing>{missing}</small>}
      </td>
    </tr>
  );
}

const STATUS_OPTIONS: { value: "keep" | "reviewing" | "canceled"; label: string }[] = [
  { value: "keep", label: "Keep" },
  { value: "reviewing", label: "Reviewing" },
  { value: "canceled", label: "Canceled" },
];

/** A compact 3-way toggle for one item's audit status — a click-to-set
 * pill row rather than a `<select>`, so triaging a long list during an
 * audit session is a single click per item instead of an open-then-pick.
 * Purely a label (see `Store::set_recurring_status`'s doc comment) —
 * marking something "Canceled" here never removes it from forecasts or
 * reminders, only from an ordinary glance at this list feeling honest
 * about what's actually still being charged. */
function StatusPill({ status, onSetStatus }: { status: Recurring["status"]; onSetStatus: (status: Recurring["status"]) => void }) {
  return (
    <span className="status-pill-group" role="group" aria-label="Audit status">
      {STATUS_OPTIONS.map((opt) => (
        <button
          key={opt.value}
          type="button"
          className={status === opt.value ? `status-pill status-pill-${opt.value} status-pill-active` : "status-pill"}
          onClick={() => onSetStatus(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </span>
  );
}

export function RecurringView({
  recurring,
  matches,
  totals,
  candidates,
  accounts,
  familyMembers,
  categoryIconMap,
  onCreate,
  onUpdate,
  onDelete,
  onSetStatus,
  onAddCandidate,
  onDismissCandidate,
  onIgnorePriceChange,
  onOpenHelp,
  initialView,
}: {
  recurring: Recurring[];
  /** Each item lined up against the charges actually posted. */
  matches: RecurringMatch[];
  totals: RecurringTotals;
  candidates: RecurringCandidate[];
  accounts: Account[];
  familyMembers: FamilyMember[];
  /** Name → explicit icon override, for every `<CategoryIcon>` rendered on
   * this page — see App.tsx's `categoryIconMap`. */
  categoryIconMap: Record<string, string | null>;
  onCreate: (
    merchant: string,
    category: string | null,
    amount: string,
    cadence: string,
    anchorDate: string,
    accountId: number | null,
    memberId: number | null,
  ) => void;
  onUpdate: (
    id: number,
    merchant: string,
    category: string | null,
    amount: string,
    cadence: string,
    anchorDate: string,
    accountId: number | null,
    memberId: number | null,
  ) => void | Promise<void>;
  onDelete: (id: number) => void;
  onSetStatus: (id: number, status: "keep" | "reviewing" | "canceled") => void;
  onAddCandidate: (candidate: RecurringCandidate) => void;
  onDismissCandidate: (candidate: RecurringCandidate) => void;
  onIgnorePriceChange: (id: number, from: string, to: string) => Promise<void>;
  /** Opens Help at this page's section (the ? beside the title). */
  onOpenHelp?: (tab: Tab) => void;
  /** The view a Dashboard card's link opens the page on (VS-121). */
  initialView?: "list" | "calendar" | "audit";
}) {
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<number | null>(null);
  useAutoCancelDelete(confirmingDeleteId, () => setConfirmingDeleteId(null));
  const [editingId, setEditingId] = useState<number | null>(null);
  const pageTitle = useRef<HTMLHeadingElement>(null);
  const [pendingPriceActions, setPendingPriceActions] = useState<Map<number, "ignore" | "update">>(new Map());

  async function resolvePriceChange(id: number, action: "ignore" | "update", save: () => void | Promise<void>) {
    setPendingPriceActions((actions) => new Map(actions).set(id, action));
    try {
      await save();
    } finally {
      setPendingPriceActions((actions) => {
        const next = new Map(actions);
        next.delete(id);
        return next;
      });
    }
  }

  const matchById = new Map(matches.map((m) => [m.recurring_id, m]));
  // A price change the amount on file already reflects has been dealt with.
  const priceChanges = recurring.flatMap<SuggestedPriceChange>((r) => {
    const change = matchById.get(r.id)?.price_change;
    if (r.status === "canceled" || !change || !(Math.abs(parseFloat(r.amount) - parseFloat(change.to)) >= 0.005)) return [];
    return [{
      recurring: r,
      from: change.from,
      to: change.to,
      pendingAction: pendingPriceActions.get(r.id),
      onIgnore: () => void resolvePriceChange(r.id, "ignore", () => onIgnorePriceChange(r.id, change.from, change.to)),
      onUpdate: () => void resolvePriceChange(r.id, "update", () =>
        onUpdate(r.id, r.merchant, r.category, change.to, r.cadence, r.anchor_date, r.account_id, r.member_id)),
    }];
  });
  const suggestionCount = candidates.length + priceChanges.length;

  // `recurring` already arrives sorted by next-due date — see
  // `Store::list_recurring`'s own doc comment — so no client-side sort is
  // needed here, just the urgency indicator below.

  // Same 3-day "due soon" window the native bill notification already
  // uses (App.tsx) — reused rather than inventing a second threshold.
  // `next_date` is always today-or-later (see `next_occurrence`'s doc
  // comment — a cadence auto-rolls a lapsed anchor forward), so there's no
  // "overdue" state to detect here, only "coming up soon."
  const todayIso = toLocalIsoDate();
  function isDueSoon(nextDate: string): boolean {
    const daysUntil = (new Date(nextDate).getTime() - new Date(todayIso).getTime()) / (1000 * 60 * 60 * 24);
    return daysUntil <= 3;
  }

  // Not persisted across sessions (unlike theme/nav-order) — not worth
  // remembering, matching the original design call.
  const [view, setView] = useState<"list" | "calendar" | "audit">(initialView ?? "list");
  const now = new Date();
  const [calendarYear, setCalendarYear] = useState(now.getFullYear());
  const [calendarMonth, setCalendarMonth] = useState(now.getMonth() + 1); // 1-12

  const calendarLabel = new Date(calendarYear, calendarMonth - 1, 1).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
  function prevCalendarMonth() {
    if (calendarMonth === 1) {
      setCalendarYear((y) => y - 1);
      setCalendarMonth(12);
    } else {
      setCalendarMonth((m) => m - 1);
    }
  }
  function nextCalendarMonth() {
    if (calendarMonth === 12) {
      setCalendarYear((y) => y + 1);
      setCalendarMonth(1);
    } else {
      setCalendarMonth((m) => m + 1);
    }
  }

  // date (ISO string) -> every recurring item landing on it this month.
  const occurrencesByDate = new Map<string, Recurring[]>();
  for (const item of recurring) {
    for (const date of projectOccurrencesInMonth(item, calendarYear, calendarMonth)) {
      const existing = occurrencesByDate.get(date);
      if (existing) existing.push(item);
      else occurrencesByDate.set(date, [item]);
    }
  }

  const firstOfMonth = new Date(calendarYear, calendarMonth - 1, 1);
  const daysInCalendarMonth = new Date(calendarYear, calendarMonth, 0).getDate();
  const calendarCells: (string | null)[] = [];
  for (let i = 0; i < firstOfMonth.getDay(); i++) calendarCells.push(null);
  for (let d = 1; d <= daysInCalendarMonth; d++) calendarCells.push(toLocalIsoDate(new Date(calendarYear, calendarMonth - 1, d)));
  while (calendarCells.length % 7 !== 0) calendarCells.push(null);

  return (
    <div className="buckets-view">
      <div className="page-top">
        <div>
          <div className="view-title-row">
            <h1 className="view-title" ref={pageTitle} tabIndex={-1}>Recurring</h1>
            {onOpenHelp && <HelpLink tab="recurring" onOpen={onOpenHelp} />}
          </div>
          <p className="view-sub">
            {recurring.length} known bill{recurring.length === 1 ? "" : "s"} and income
            {suggestionCount > 0
              ? ` — ${suggestionCount} suggestion${suggestionCount === 1 ? "" : "s"} to review.`
              : " — nothing flagged for review."}
          </p>
        </div>
      </div>
      {/* Two totals, each a month in large text with its year as small text underneath: the
          yearly figures stay on the page, just not as tiles of their own. */}
      <div className="stats" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
        <div className="stat tint-neutral">
          <span className="stat-label">Bills</span>
          <span className="stat-value">
            {formatAmount(totals.monthly_expense)}
            <span className="stat-value-unit"> a month</span>
          </span>
          <span className="stat-sub">{formatAmount(totals.annual_expense)} a year</span>
        </div>
        <div className="stat tint-neutral">
          <span className="stat-label">Income</span>
          <span className="stat-value">
            {formatAmount(totals.monthly_income)}
            <span className="stat-value-unit"> a month</span>
          </span>
          <span className="stat-sub">{formatAmount(totals.annual_income)} a year · estimate</span>
        </div>
      </div>

      <SuggestedRecurringSection
        candidates={candidates}
        priceChanges={priceChanges}
        categoryIconMap={categoryIconMap}
        onAdd={onAddCandidate}
        onDismiss={onDismissCandidate}
        pageTitle={pageTitle}
      />

      <div className="view-toggle" role="group" aria-label="List or calendar view">
        <button type="button" className={view === "list" ? "view-toggle-active" : ""} onClick={() => setView("list")}>
          List
        </button>
        <button
          type="button"
          className={view === "calendar" ? "view-toggle-active" : ""}
          onClick={() => setView("calendar")}
        >
          Calendar
        </button>
        <button type="button" className={view === "audit" ? "view-toggle-active" : ""} onClick={() => setView("audit")}>
          Audit
        </button>
      </div>

      {view === "calendar" && (
        <div className="card">
          <div className="month-nav">
            <button type="button" className="modal-secondary" onClick={prevCalendarMonth} aria-label="Previous month">
              ‹
            </button>
            <span className="month-label">{calendarLabel}</span>
            <button type="button" className="modal-secondary" onClick={nextCalendarMonth} aria-label="Next month">
              ›
            </button>
          </div>
          <div className="cal-grid">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((label) => (
              <div key={label} className="cal-weekday">
                {label}
              </div>
            ))}
            {calendarCells.map((date, i) => {
              if (!date) return <div key={i} className="cal-day cal-day-empty" />;
              const items = occurrencesByDate.get(date) ?? [];
              return (
                <div key={date} className={date === todayIso ? "cal-day cal-day-today" : "cal-day"}>
                  <span className="cal-day-num">{Number(date.slice(-2))}</span>
                  {items.map((item, j) => (
                    <div
                      key={`${item.id}-${j}`}
                      // `isDueSoon` assumes today-or-later by construction
                      // (see its own comment) — true for `r.next_date` in
                      // the list view, but the calendar can show *past*
                      // days in the current month too, which must never
                      // read as "coming up soon."
                      className={date >= todayIso && isDueSoon(date) ? "cal-item cal-item-due-soon" : "cal-item"}
                      title={`${item.merchant} — ${formatAmount(item.amount)}`}
                    >
                      <span className="cal-item-merchant">{item.merchant}</span>
                      <span className="cal-item-amount">{fmtMoneyShort(parseFloat(item.amount))}</span>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {view === "list" && (
      <div className="table-scroll">
      <table className="ledger recurring-table" data-recurring-table>
        <thead>
          <tr>
            <th>Merchant</th>
            <th>Account</th>
            <th>Cadence</th>
            <th>Next due</th>
            <th className="amount-col">Amount</th>
            <th>Status</th>
            <th className="actions-col"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {recurring.map((r) =>
            editingId === r.id ? (
              <EditRecurringRow
                key={r.id}
                item={r}
                accounts={accounts}
                familyMembers={familyMembers}
                onCancel={() => setEditingId(null)}
                onSave={(merchant, category, amount, cadence, anchorDate, accountId, memberId) => {
                  onUpdate(r.id, merchant, category, amount, cadence, anchorDate, accountId, memberId);
                  setEditingId(null);
                }}
              />
            ) : (
              <tr key={r.id} className={r.status === "canceled" ? "recurring-row-canceled" : undefined}>
                <td data-label="Merchant">
                  <div className="cell-with-icon">
                    <span className="row-icon-badge">
                      <CategoryIcon category={r.category} iconKey={r.category ? categoryIconMap[r.category] : null} />
                    </span>
                    <div>
                      <div className="account-name-cell">{r.merchant}</div>
                      {r.member_name && <span className="account-col">{r.member_name}</span>}
                    </div>
                  </div>
                </td>
                <td data-label="Account">{r.account_name ?? <span className="account-col">—</span>}</td>
                <td data-label="Cadence">
                  <span className="confidence-badge">{cadenceLabel(r.cadence)}</span>
                </td>
                <td data-label="Next due">
                  {formatDisplayDate(r.next_date)}
                  {isDueSoon(r.next_date) && <span className="budget-alert-badge budget-alert-warning">Due soon</span>}
                  {(() => {
                    const note = matchNote(r, matchById.get(r.id));
                    return note ? (
                      <div className={`match-note match-note-${note.state}`} data-match-state={note.state}>
                        {note.text}
                      </div>
                    ) : null;
                  })()}
                </td>
                <td className="amount-col" data-label="Amount">{formatAmount(r.amount)}</td>
                <td data-label="Status">
                  <StatusPill status={r.status} onSetStatus={(status) => onSetStatus(r.id, status)} />
                </td>
                <td className="actions-col" data-label="Actions">
                  {confirmingDeleteId === r.id ? (
                    <span className="row-delete-confirm">
                      <button type="button" className="modal-secondary" onClick={() => setConfirmingDeleteId(null)}>
                        Cancel
                      </button>
                      <button type="button" className="btn-danger" onClick={() => onDelete(r.id)}>
                        Delete
                      </button>
                    </span>
                  ) : (
                    <span className="row-delete-confirm">
                      <button type="button" className="modal-secondary" onClick={() => setEditingId(r.id)}>
                        Edit
                      </button>
                      <button type="button" className="modal-secondary" onClick={() => setConfirmingDeleteId(r.id)}>
                        Delete
                      </button>
                    </span>
                  )}
                </td>
              </tr>
            ),
          )}
          {recurring.length === 0 && (
            <tr>
              <td colSpan={7} className="empty-state">
                No recurring items yet. Add a regular bill or payday to see what's coming up.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      </div>
      )}

      {view === "audit" && (
        <div className="table-scroll">
        <table className="ledger">
          <thead>
            <tr>
              <th>Merchant</th>
              <th>Cadence</th>
              <th className="amount-col">Normalized monthly cost</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {[...recurring]
              .sort((a, b) => normalizedMonthlyCost(b) - normalizedMonthlyCost(a))
              .map((r) => (
                <tr key={r.id} className={r.status === "canceled" ? "recurring-row-canceled" : undefined}>
                  <td>
                    <div className="cell-with-icon">
                      <span className="row-icon-badge">
                        <CategoryIcon category={r.category} iconKey={r.category ? categoryIconMap[r.category] : null} />
                      </span>
                      <div className="account-name-cell">{r.merchant}</div>
                    </div>
                  </td>
                  <td>
                    <span className="confidence-badge">{cadenceLabel(r.cadence)}</span>
                  </td>
                  <td className="amount-col">{formatAmount(normalizedMonthlyCost(r).toFixed(2))}</td>
                  <td>
                    <StatusPill status={r.status} onSetStatus={(status) => onSetStatus(r.id, status)} />
                  </td>
                </tr>
              ))}
            {recurring.length === 0 && (
              <tr>
                <td colSpan={4} className="empty-state">
                  No recurring items to audit yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
        </div>
      )}

      <NewRecurringForm accounts={accounts} familyMembers={familyMembers} onCreate={onCreate} />
    </div>
  );
}
