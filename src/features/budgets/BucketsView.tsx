import { amountProblem, signedAmount, type Direction } from "../../shared/lib/transactionDirection";
import { isPhone } from "../../shared/lib/isPhone";
import { PhoneDirection, PhoneField } from "../../shared/ui/PhoneField";
import { pickableAccounts } from "../../shared/lib/hiddenAccounts";
import "./BudgetAndGoals.css";
import { FormEvent, useState } from "react";
import type { Account, Bucket, FamilyMember } from "../../shared/lib/types";
import { formatAmount, formatDisplayDate, formatMonthYear, toLocalIsoDate } from "../../shared/lib/format";
import { DateField } from "../../shared/ui/DateField";
import { useAutoCancelDelete } from "../../shared/hooks/useAutoCancelDelete";
import { BUCKET_ICON_OPTIONS, BucketIcon, isBucketIconKey, type BucketIconKey } from "../../shared/ui/icons";
import { goalPlan, type GoalPlan } from "../../shared/lib/goalPlan";
import { daysLeft, linkedLabel } from "../../shared/lib/goalFigures";
import { PinToDashboardButton } from "../../shared/ui/PinToDashboardButton";
import type { WidgetId } from "../../shared/lib/dashboardLayout";
import { amountTextProblem } from "../../shared/lib/amountProblem";
import { usePopover } from "../../shared/hooks/usePopover";
import { MenuSelect } from "../../shared/ui/MenuSelect";
import { HelpLink } from "../../shared/ui/HelpLink";
import type { Tab } from "../../shared/native/appTypes";

const BUCKET_COLORS = ["#1E9E76", "#3E7CB8", "#C08A2E", "#8A5FB0", "#BD5B3C", "#4E8FC9", "#B0526A", "#5FA85E"];

function ColorPicker({ value, onChange }: { value: string | null; onChange: (color: string | null) => void }) {
  return (
    <div className="bucket-color-picker" role="group" aria-label="Card color">
      <button
        type="button"
        className={value === null ? "bucket-color-swatch bucket-color-swatch-none bucket-color-swatch-active" : "bucket-color-swatch bucket-color-swatch-none"}
        title="No color"
        onClick={() => onChange(null)}
      />
      {BUCKET_COLORS.map((c) => (
        <button
          type="button"
          key={c}
          className={value === c ? "bucket-color-swatch bucket-color-swatch-active" : "bucket-color-swatch"}
          style={{ background: c }}
          title={c}
          onClick={() => onChange(c)}
        />
      ))}
    </div>
  );
}

/** Lets a user override the name-guessed icon (`icons/bucketIcons.tsx`) with an
 * explicit choice — `null` means "keep guessing from the name," same
 * no-explicit-color convention `ColorPicker` above already uses. */
function IconPicker({
  name,
  value,
  onChange,
}: {
  name: string;
  value: BucketIconKey | null;
  onChange: (key: BucketIconKey | null) => void;
}) {
  return (
    <div className="icon-picker" role="group" aria-label="Icon">
      {BUCKET_ICON_OPTIONS.map((opt) => (
        <button
          type="button"
          key={opt.key}
          className={value === opt.key ? "icon-picker-swatch icon-picker-swatch-active" : "icon-picker-swatch"}
          title={opt.key}
          aria-label={`Use the ${opt.key} icon`}
          onClick={() => onChange(opt.key)}
        >
          <BucketIcon name={name} iconKey={opt.key} />
        </button>
      ))}
    </div>
  );
}

/** Open state lives in `BucketsView`, so the empty page's "Create a goal" and starting points can
 * open this form (with `initialName`, and for some `initialTarget`, filled in) from outside it. */
function NewBucketForm({
  accounts,
  familyMembers,
  open,
  onOpenChange,
  initialName,
  initialTarget,
  onCreate,
}: {
  accounts: Account[];
  familyMembers: FamilyMember[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialName?: string;
  initialTarget?: string;
  onCreate: (
    name: string,
    targetAmount: string | null,
    targetDate: string | null,
    accountId: number | null,
    memberId: number | null,
    sinkingAmount: string | null,
    color: string | null,
    iconKey: string | null,
    tracksAccount: boolean,
  ) => void;
}) {
  // The empty page mounts this form already open, so the name (and target) start from the initial ones too.
  const [name, setName] = useState(initialName ?? "");
  const [target, setTarget] = useState(initialTarget ?? "");
  const [targetDate, setTargetDate] = useState("");
  const [accountId, setAccountId] = useState("");
  const [memberId, setMemberId] = useState("");
  const [sinkingAmount, setSinkingAmount] = useState("");
  const [color, setColor] = useState<string | null>(null);
  const [iconKey, setIconKey] = useState<BucketIconKey | null>(null);
  const [tracksAccount, setTracksAccount] = useState(false);
  // An example name replaces the name field each time the form opens with one; opening without one
  // keeps whatever is already in the field, like the other fields.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open && initialName) setName(initialName);
    if (open && initialTarget) setTarget(initialTarget);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    onCreate(
      name.trim(),
      target.trim() ? target.trim() : null,
      targetDate.trim() ? targetDate.trim() : null,
      accountId ? Number(accountId) : null,
      memberId ? Number(memberId) : null,
      sinkingAmount.trim() ? sinkingAmount.trim() : null,
      color,
      iconKey,
      tracksAccount && accountId !== "",
    );
    setName("");
    setTarget("");
    setTargetDate("");
    setAccountId("");
    setMemberId("");
    setSinkingAmount("");
    setColor(null);
    setIconKey(null);
    setTracksAccount(false);
    onOpenChange(false);
  }

  if (!open) {
    return (
      <button type="button" className="add-tile" onClick={() => onOpenChange(true)}>
        <span className="add-tile-plus" aria-hidden="true">+</span>
        New goal
      </button>
    );
  }

  return (
    <form className="bucket-new-form" onSubmit={handleSubmit}>
      <PhoneField label="Name">
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder='e.g. "Emergency Fund"' />
      </PhoneField>
      <PhoneField label="Target amount">
        <input inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="Target amount (optional)" />
      </PhoneField>
      <PhoneField label="Target date">
        <DateField value={targetDate} onChange={setTargetDate} ariaLabel="Target date (optional)" placeholder="Target date (optional)" title="Target date" />
      </PhoneField>
      <PhoneField label="Account">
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
      </PhoneField>
      {accountId !== "" && (
        <label className="bucket-track-toggle">
          <input type="checkbox" checked={tracksAccount} onChange={(e) => setTracksAccount(e.target.checked)} />
          Progress follows this account's balance
        </label>
      )}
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
      <PhoneField label="Add every month">
        <input
          value={sinkingAmount}
          onChange={(e) => setSinkingAmount(e.target.value)} inputMode="decimal"
          placeholder="Auto-contribute monthly (optional)"
          title="Automatically add this amount once a month, for an irregular annual cost like insurance or gifts"
        />
      </PhoneField>
      <IconPicker name={name} value={iconKey} onChange={setIconKey} />
      <ColorPicker value={color} onChange={setColor} />
      <div className="bucket-new-form-actions">
        <button type="submit" disabled={!name.trim()}>
          Create
        </button>
        <button type="button" className="modal-secondary" onClick={() => onOpenChange(false)}>
          Cancel
        </button>
        {/* VS-68: what the greyed-out Create is waiting for. */}
        {!name.trim() && <small className="field-problem" role="status" data-goal-name-missing>Enter a goal name.</small>}
      </div>
    </form>
  );
}

/** The empty Goals page's starting points (from the UI mockup). The emergency fund suggests three
 * months of the household's average spending, rounded to the nearest $100, when there is any. */
function goalStarters(avgMonthlySpend: string): { name: string; description: string; target?: string }[] {
  const threeMonths = Math.round((parseFloat(avgMonthlySpend) * 3) / 100) * 100;
  const emergency =
    threeMonths > 0
      ? { name: "Emergency fund", description: `3 months of spending, about ${formatAmount(threeMonths.toFixed(2)).replace(/\.00$/, "")}`, target: String(threeMonths) }
      : { name: "Emergency fund", description: "3 months of your spending" };
  return [
    emergency,
    { name: "Holiday", description: "A trip next summer, you pick the amount" },
    { name: "Once-a-year bill", description: "Car insurance or a subscription, saved monthly" },
  ];
}

function EditBucketForm({
  bucket,
  accounts,
  onSave,
  onCancel,
}: {
  bucket: Bucket;
  accounts: Account[];
  onSave: (
    targetAmount: string | null,
    targetDate: string | null,
    accountId: number | null,
    sinkingAmount: string | null,
    color: string | null,
    iconKey: string | null,
    tracksAccount: boolean,
    /** The new name, or null when it was left as it was. */
    name: string | null,
  ) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(bucket.name);
  const [target, setTarget] = useState(bucket.target_amount ?? "");
  const [tracksAccount, setTracksAccount] = useState(bucket.tracks_account);
  const [targetDate, setTargetDate] = useState(bucket.target_date ?? "");
  const [accountId, setAccountId] = useState(bucket.account_id !== null ? String(bucket.account_id) : "");
  const [sinkingAmount, setSinkingAmount] = useState(bucket.sinking_amount ?? "");
  const [color, setColor] = useState<string | null>(bucket.color);
  const [iconKey, setIconKey] = useState<BucketIconKey | null>(
    bucket.icon_key && isBucketIconKey(bucket.icon_key) ? bucket.icon_key : null,
  );

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    onSave(
      target.trim() ? target.trim() : null,
      targetDate.trim() ? targetDate.trim() : null,
      accountId ? Number(accountId) : null,
      sinkingAmount.trim() ? sinkingAmount.trim() : null,
      color,
      iconKey,
      tracksAccount && accountId !== "",
      name.trim() === bucket.name ? null : name.trim(),
    );
  }

  return (
    <form className="bucket-new-form" onSubmit={handleSubmit}>
      <PhoneField label="Name">
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} aria-label="Goal name" placeholder="Goal name" />
      </PhoneField>
      <PhoneField label="Target amount">
        <input
          value={target}
          onChange={(e) => setTarget(e.target.value)} inputMode="decimal"
          placeholder="Target amount (optional)"
        />
      </PhoneField>
      <PhoneField label="Target date">
        <DateField value={targetDate} onChange={setTargetDate} ariaLabel="Target date (optional)" placeholder="Target date (optional)" title="Target date" />
      </PhoneField>
      <PhoneField label="Account">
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
      </PhoneField>
      {accountId !== "" && (
        <label className="bucket-track-toggle">
          <input type="checkbox" checked={tracksAccount} onChange={(e) => setTracksAccount(e.target.checked)} />
          Progress follows this account's balance
        </label>
      )}
      <PhoneField label="Add every month">
        <input
          value={sinkingAmount}
          onChange={(e) => setSinkingAmount(e.target.value)} inputMode="decimal"
          placeholder="Auto-contribute monthly (optional)"
          title="Automatically add this amount once a month, for an irregular annual cost like insurance or gifts"
        />
      </PhoneField>
      <IconPicker name={bucket.name} value={iconKey} onChange={setIconKey} />
      <ColorPicker value={color} onChange={setColor} />
      <div className="bucket-new-form-actions">
        <button type="submit" disabled={!name.trim()}>
          Save
        </button>
        <button type="button" className="modal-secondary" onClick={onCancel}>
          Cancel
        </button>
        {/* VS-68: what the greyed-out Save is waiting for. */}
        {!name.trim() && <small className="field-problem" role="status" data-goal-name-missing>Enter a goal name.</small>}
      </div>
    </form>
  );
}

/** "+ Add" on a goal card: the amount and note inputs used to sit on every
 * card all the time; now they open on demand, so a page of goals reads as
 * progress rather than a wall of empty inputs. */
function ContributePopover({
  bucketId,
  onAddContribution,
}: {
  bucketId: number;
  onAddContribution: (bucketId: number, date: string, amount: string, note: string | null) => void;
}) {
  const today = toLocalIsoDate();
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const { open, setOpen, rootRef, triggerRef } = usePopover();
  // VS-49: what is stopping Add, said beside it instead of only greying it out.
  // A phone picks Add / Take out; a computer types the minus.
  const [direction, setDirection] = useState<Direction>("in");
  const signed = isPhone() ? signedAmount(amount, direction) : amount.trim();
  const missing = !amount.trim()
    ? "Enter an amount."
    : amountTextProblem(amount) ?? (isPhone() && amountProblem(amount) !== null ? "Enter an amount like 25.00, without a minus sign." : null);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (missing !== null || signed === null) return;
    onAddContribution(bucketId, today, signed, note.trim() ? note.trim() : null);
    setAmount("");
    setNote("");
    setOpen(false);
  }

  return (
    <div className="bucket-contribute" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="modal-secondary"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="true"
        aria-expanded={open}
      >
        + Add
      </button>
      {open && (
        <form className="bucket-contribute-panel" onSubmit={handleSubmit}>
          <PhoneDirection direction={direction} onChange={setDirection} labels={["Take out", "Add"]} />
          <input
            autoFocus
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder={isPhone() ? "Amount" : "Amount (negative = withdrawal)"}
            aria-label="Contribution amount"
            aria-invalid={amountTextProblem(amount) !== null}
            className="text-input"
          />
          <input className="text-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional)" aria-label="Contribution note" />
          <div className="bucket-new-form-actions">
            <button type="submit" disabled={missing !== null}>
              Add
            </button>
            <button type="button" className="modal-secondary" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
          {missing && <small className="field-problem" role="status" data-contribution-missing>{missing}</small>}
        </form>
      )}
    </div>
  );
}

/** "Jun 2027" / "Dec 18" (or "Dec 18, 2027" for another year) from a stored "YYYY-MM-DD". */
function shortDate(iso: string, withDay: boolean): string {
  return withDay ? formatDisplayDate(iso) : formatMonthYear(iso);
}

/** The projection lines under a goal's progress bar: where the recent pace
 * lands, and — when there's a target date — what it would take to make it. */
function GoalPlanLines({ plan, targetDate }: { plan: GoalPlan; targetDate: string | null }) {
  if (plan.status === "no_target") return null;
  if (plan.status === "reached") {
    return (
      <p className="goal-plan" data-goal-status="reached">
        <span className="goal-badge goal-badge-good">Goal reached</span>
      </p>
    );
  }
  const badge =
    plan.status === "on_track" ? (
      <span className="goal-badge goal-badge-good">On track</span>
    ) : plan.status === "behind" ? (
      <span className="goal-badge goal-badge-warn">Behind</span>
    ) : null;
  return (
    <p className="goal-plan" data-goal-status={plan.status}>
      {badge}
      <span className="goal-plan-text">
        {plan.projectedFinish
          ? `At your recent pace: ${shortDate(plan.projectedFinish, false)}`
          : "No recent progress to project from"}
        {plan.needsPerMonth !== null && targetDate && (
          <>
            {" · "}
            <span data-goal-needs>{`needs $${Math.ceil(plan.needsPerMonth).toLocaleString("en-US")}/mo`}</span> to reach it by{" "}
            {shortDate(targetDate, true)}
          </>
        )}
      </span>
    </p>
  );
}

export function BucketsView({
  buckets,
  accounts,
  familyMembers,
  onCreateBucket,
  onUpdateBucketDetails,
  onAddContribution,
  onDeleteBucket,
  onOpenHelp,
  avgMonthlySpend = "0",
  layoutWidgets,
  onPinWidget,
}: {
  buckets: Bucket[];
  accounts: Account[];
  familyMembers: FamilyMember[];
  onCreateBucket: (
    name: string,
    targetAmount: string | null,
    targetDate: string | null,
    accountId: number | null,
    memberId: number | null,
    sinkingAmount: string | null,
    color: string | null,
    iconKey: string | null,
    tracksAccount: boolean,
  ) => void;
  onUpdateBucketDetails: (
    id: number,
    targetAmount: string | null,
    targetDate: string | null,
    accountId: number | null,
    sinkingAmount: string | null,
    color: string | null,
    iconKey: string | null,
    tracksAccount: boolean,
    name: string | null,
  ) => void | Promise<boolean | void>;
  onAddContribution: (bucketId: number, date: string, amount: string, note: string | null) => void;
  onDeleteBucket: (id: number) => void;
  /** Opens Help at this page's section (the ? beside the title). */
  onOpenHelp?: (tab: Tab) => void;
  /** Average monthly spending (the Dashboard's runway figure), for the emergency-fund starting point. */
  avgMonthlySpend?: string;
  layoutWidgets: WidgetId[];
  onPinWidget: (id: WidgetId) => void;
}) {
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<number | null>(null);
  useAutoCancelDelete(confirmingDeleteId, () => setConfirmingDeleteId(null));
  const [editingId, setEditingId] = useState<number | null>(null);
  const [newGoalOpen, setNewGoalOpen] = useState(false);
  const [newGoalName, setNewGoalName] = useState("");
  const [newGoalTarget, setNewGoalTarget] = useState("");
  const today = new Date();

  function openNewGoal(name: string, target = "") {
    setNewGoalName(name);
    setNewGoalTarget(target);
    setNewGoalOpen(true);
  }

  function changeNewGoalOpen(open: boolean) {
    setNewGoalOpen(open);
    if (!open) {
      setNewGoalName("");
      setNewGoalTarget("");
    }
  }

  const newGoalForm = (
    <NewBucketForm
      accounts={accounts}
      familyMembers={familyMembers}
      open={newGoalOpen}
      onOpenChange={changeNewGoalOpen}
      initialName={newGoalName}
      initialTarget={newGoalTarget}
      onCreate={onCreateBucket}
    />
  );

  const pin = (
    <span className="no-print" data-goals-pin>
      <span className="account-col" style={{ marginRight: 10 }}>Savings goals</span>
      <PinToDashboardButton widgetId="goals_overview" layoutWidgets={layoutWidgets} onPin={onPinWidget} />
    </span>
  );

  if (buckets.length === 0) {
    return (
      <div className="buckets-view">
        <div className="page-top">
          <div>
            <div className="view-title-row">
              <h1 className="view-title">Goals</h1>
              {onOpenHelp && <HelpLink tab="buckets" onOpen={onOpenHelp} />}
            </div>
            <p className="view-sub">Money you're setting aside for something</p>
          </div>
          {pin}
        </div>
        <div className="goals-empty">
          {newGoalOpen ? (
            newGoalForm
          ) : (
            <>
              <span className="goals-empty-icon" aria-hidden="true">
                <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <circle cx="12" cy="12" r="8" />
                  <circle cx="12" cy="12" r="4" />
                  <circle cx="12" cy="12" r="0.8" fill="currentColor" />
                </svg>
              </span>
              <h2>Save toward something</h2>
              <p className="goals-empty-lede">
                A goal is an amount you want to have by a date: a holiday, a new car, a cushion for emergencies, or a bill
                that comes once a year. Vault Spend shows how much to put aside each month to get there.
              </p>
              <button type="button" className="goals-empty-create" onClick={() => openNewGoal("")}>
                Create a goal
              </button>
              <p className="goals-empty-or">Or start from one of these:</p>
              <div className="goals-empty-starters" role="group" aria-label="Start from one of these">
                {goalStarters(avgMonthlySpend).map((starter) => (
                  <button key={starter.name} type="button" className="goals-empty-starter" onClick={() => openNewGoal(starter.name, starter.target)}>
                    <b>{starter.name}</b>
                    <span>{starter.description}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="buckets-view">
      <div className="page-top">
        <div>
          <div className="view-title-row">
            <h1 className="view-title">Goals</h1>
            {onOpenHelp && <HelpLink tab="buckets" onOpen={onOpenHelp} />}
          </div>
          <p className="view-sub">Money you're setting aside for something, like a holiday or a yearly bill.</p>
        </div>
        {pin}
      </div>
      <div className="buckets-grid">
        {buckets.map((b) => {
          const saved = parseFloat(b.saved_amount);
          const target = b.target_amount ? parseFloat(b.target_amount) : null;
          const pct = target && target > 0 ? Math.min(100, Math.max(0, (saved / target) * 100)) : null;
          const plan = goalPlan(b, today);
          const linked = linkedLabel(b);
          return (
            <div key={b.id} className="bucket-card" style={b.color ? { borderTop: `3px solid ${b.color}` } : undefined}>
              <div className="bucket-card-header">
                <h2 className="cell-with-icon">
                  <span className="bucket-ico">
                    <BucketIcon name={b.name} iconKey={b.icon_key} />
                  </span>
                  {b.name}
                </h2>
                {confirmingDeleteId === b.id ? (
                  <span className="row-delete-confirm">
                    <button type="button" className="modal-secondary" onClick={() => setConfirmingDeleteId(null)}>
                      Cancel
                    </button>
                    <button type="button" className="btn-danger" onClick={() => onDeleteBucket(b.id)}>
                      Delete
                    </button>
                  </span>
                ) : (
                  <span className="row-delete-confirm">
                    <button type="button" className="modal-secondary" onClick={() => setEditingId(b.id)}>
                      Edit
                    </button>
                    <button type="button" className="modal-secondary" onClick={() => setConfirmingDeleteId(b.id)}>
                      Delete
                    </button>
                  </span>
                )}
              </div>
              <p className="bucket-saved">
                {formatAmount(b.saved_amount)}
                {b.target_amount && <span className="bucket-target"> of {formatAmount(b.target_amount)}</span>}
              </p>
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${pct ?? 100}%`, background: b.color ?? undefined }}></div>
              </div>
              <p className="bucket-meta-row">
                <span>{pct !== null ? `${Math.round(pct)}% funded` : "No target"}</span>
                <span>{b.target_date ? `${daysLeft(b.target_date)} days left` : "—"}</span>
              </p>
              <GoalPlanLines plan={plan} targetDate={b.target_date} />
              {linked && <p className="bucket-target">{linked}</p>}
              {b.sinking_amount && (
                <p className="bucket-target" title="Automatically added to this bucket once a month">
                  Auto: {formatAmount(b.sinking_amount)}/mo
                </p>
              )}
              {editingId === b.id ? (
                <EditBucketForm
                  bucket={b}
                  accounts={accounts}
                  onCancel={() => setEditingId(null)}
                  onSave={async (targetAmount, targetDate, accountId, sinkingAmount, color, iconKey, tracksAccount, name) => {
                    // A refused save (say, a name another goal already has) leaves the form open with what was typed.
                    const saved = await onUpdateBucketDetails(b.id, targetAmount, targetDate, accountId, sinkingAmount, color, iconKey, tracksAccount, name);
                    if (saved !== false) setEditingId(null);
                  }}
                />
              ) : b.tracks_account && b.account_id !== null ? null : (
                <ContributePopover bucketId={b.id} onAddContribution={onAddContribution} />
              )}
            </div>
          );
        })}
        {newGoalForm}
      </div>
    </div>
  );
}
