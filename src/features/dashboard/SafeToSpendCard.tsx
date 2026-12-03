import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { PRIVACY_MASK, isPrivacyOn, subscribePrivacy } from "../../shared/lib/privacy";
import type { BillAwareForecast } from "../../shared/lib/types";
import { formatAmount, formatDisplayDate, toLocalIsoDate } from "../../shared/lib/format";
import { safeToSpend } from "./safeToSpend";
import { getCurrentGeneration, getProfileUiState, setProfileUiState } from "../../shared/lib/profileUiState";

// The slider follows the redesign demo: $0 to $10,000 in $250 steps. A larger buffer saved earlier
// (the old box took any amount) raises the top so the slider can reach it. The thumb can only sit on a step, so the
// amount beside it is what shows the exact value the maths uses.
const BUFFER_STEP = 250;
const BUFFER_MAX = 10000;

function parseBuffer(stored: string | null): number {
  const parsed = parseFloat(stored ?? "");
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

async function loadBuffer(): Promise<number> {
  try {
    return parseBuffer(await getProfileUiState("safe_to_spend_buffer"));
  } catch {
    return 0; // unavailable/corrupt value — just no buffer
  }
}

async function saveBuffer(value: number) {
  try {
    const generation = await getCurrentGeneration();
    await setProfileUiState("safe_to_spend_buffer", String(value), generation);
  } catch {
    // a failed write only means the buffer isn't remembered next launch
  }
}

/** Dashboard widget: "how much can I spend on everyday things until I get
 * paid?" — cash now, minus every Recurring bill due before the next
 * paycheck, minus an optional buffer the user chooses to keep (remembered
 * per viewer, like the theme). All the arithmetic is `safeToSpend`; this
 * only lays it out. */
export function SafeToSpendCard({
  forecast,
  onOpenRecurring,
}: {
  forecast: BillAwareForecast;
  onOpenRecurring: () => void;
}) {
  const [buffer, setBuffer] = useState(0);
  // The Hide amounts mask only rewrites visible text, so the spoken value is masked here.
  const hidden = useSyncExternalStore(subscribePrivacy, isPrivacyOn, () => false);
  const bufferId = useId();

  useEffect(() => {
    let cancelled = false;
    loadBuffer().then((saved) => {
      if (!cancelled && saved > 0) setBuffer(saved);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const bufferMax = Math.max(BUFFER_MAX, Math.ceil(buffer / BUFFER_STEP) * BUFFER_STEP);
  // Whole dollars, as the demo shows it; an earlier buffer with cents keeps them, so this always agrees with the sum below.
  const bufferAmount = "$" + buffer.toLocaleString("en-US", Number.isInteger(buffer) ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // Saved once when the move is finished, not on every tick of a drag. The browser's own `change` event
  // is that moment for a mouse, touch, keys and assistive technology alike (React's onChange is `input`).
  const slider = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = slider.current;
    if (!el) return;
    const finished = () => saveBuffer(Math.max(0, parseFloat(el.value) || 0));
    el.addEventListener("change", finished);
    return () => el.removeEventListener("change", finished);
  }, [forecast.uses_recurring]);

  const cash = parseFloat(forecast.start_balance);
  const result = useMemo(
    () => safeToSpend({ cash, events: forecast.events, today: toLocalIsoDate(new Date()), buffer }),
    [cash, forecast.events, buffer],
  );

  if (!forecast.uses_recurring) {
    return (
      <div className="card safe-to-spend-card" data-safe-to-spend="unavailable">
        <div className="card-head">
          <span className="reports-section-title">Safe to spend</span>
        </div>
        <p className="modal-message-secondary">
          Add your bills and paycheck to Recurring and this will show how much you can spend before you're next paid.
        </p>
        <button type="button" className="modal-secondary" onClick={onOpenRecurring}>
          Open Recurring
        </button>
      </div>
    );
  }

  const billsTotal = result.bills.reduce((sum, b) => sum + Math.abs(parseFloat(b.amount)), 0);
  return (
    <div className="card safe-to-spend-card" data-safe-to-spend={result.amount < 0 ? "negative" : "positive"}>
      <div className="card-head">
        <span className="reports-section-title">Safe to spend</span>
      </div>
      <p className={result.amount < 0 ? "safe-amount safe-amount-negative" : "safe-amount"}>
        {formatAmount(result.amount.toFixed(2))}
      </p>
      <p className="modal-message-secondary">
        {result.nextIncome
          ? `until ${result.nextIncome.label} on ${formatDisplayDate(result.nextIncome.date)} (${result.daysUntilPayday} day${result.daysUntilPayday === 1 ? "" : "s"})`
          : "after every bill in the next 45 days — no paycheck is on your Recurring list"}
        {result.perDay !== null && ` · about ${formatAmount(result.perDay.toFixed(2))} a day`}
      </p>
      <p className="modal-message-secondary">
        {formatAmount(cash.toFixed(2))} in cash − {formatAmount(billsTotal.toFixed(2))} of{" "}
        {result.bills.length} bill{result.bills.length === 1 ? "" : "s"} due before then
        {buffer > 0 && ` − ${formatAmount(buffer.toFixed(2))} buffer`}
      </p>
      <div className="safe-buffer">
        <label htmlFor={bufferId}>Keep a buffer of</label>
        <input
          id={bufferId}
          type="range"
          min={0}
          max={bufferMax}
          step={BUFFER_STEP}
          value={buffer}
          aria-label="Buffer to keep"
          aria-valuetext={hidden ? PRIVACY_MASK : bufferAmount}
          onChange={(e) => setBuffer(Math.max(0, parseFloat(e.target.value) || 0))}
          ref={slider}
        />
        <output htmlFor={bufferId} className="safe-buffer-amount">
          {bufferAmount}
        </output>
      </div>
    </div>
  );
}
