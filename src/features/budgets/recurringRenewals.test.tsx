// @vitest-environment jsdom
//
// VS-99: trials and renewals on the Recurring page, To do and calendar.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";

const openUrl = vi.fn(async (_url: string) => {});
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: (url: string) => openUrl(url) }));

import { RecurringView } from "./RecurringView";
import { calendarMonth } from "./recurringFigures";
import { attentionItems } from "../dashboard/needsAttention";
import type { Recurring, RecurringMatch } from "../../shared/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function item(over: Partial<Recurring>): Recurring {
  return {
    id: 1, merchant: "Streamly", category: null, amount: "-10.00", cadence: "monthly", anchor_date: "2026-10-01",
    next_date: "2099-11-01", account_id: null, account_name: null, member_id: null, member_name: null, status: "keep", ...over,
  };
}
const match = (over: Partial<RecurringMatch>): RecurringMatch => ({
  recurring_id: 1, state: "paid", last_due: null, last_paid_date: null, last_paid_amount: null, price_change: null, ...over,
});

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  openUrl.mockClear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(over: Partial<ComponentProps<typeof RecurringView>> = {}) {
  const props: ComponentProps<typeof RecurringView> = {
    recurring: [item({})], matches: [], totals: { monthly_expense: "0", annual_expense: "0", monthly_income: "0", annual_income: "0" },
    candidates: [], accounts: [], familyMembers: [], categoryIconMap: {}, layoutWidgets: [], onPinWidget: vi.fn(), onCreate: vi.fn(),
    onUpdate: vi.fn(), onDelete: vi.fn(), onSetStatus: vi.fn(), onSaveDetails: vi.fn(async () => true), onAddCandidate: vi.fn(),
    onDismissCandidate: vi.fn(), onIgnorePriceChange: vi.fn(async () => {}), ...over,
  };
  act(() => root.render(<RecurringView {...props} />));
  return props;
}

const body = () => document.body.textContent ?? "";
const button = (label: string, within: ParentNode = document) =>
  [...within.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === label)!;
const click = (el: Element) => act(() => (el as HTMLElement).click());
function type(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const field = (label: string) => {
  const found = [...document.querySelectorAll<HTMLElement>("label")].find((l) => l.textContent?.startsWith(label))!;
  return (found.querySelector("input, textarea") ?? document.getElementById(found.getAttribute("for")!)) as HTMLInputElement;
};
const openDetails = () => click(button("Trial & renewal"));
const save = () => act(async () => button("Save", document.querySelector('[role="dialog"]')!).click());

describe("Recurring: trials and renewals", () => {
  it("offers To cancel as a step before Canceled", () => {
    const props = render();
    click(button("To cancel"));
    expect(props.onSetStatus).toHaveBeenCalledWith(1, "cancelling");
  });

  it("says when to decide, when the trial ends and that the item is still charged", () => {
    render({ recurring: [item({ status: "cancelling", trial_ends_on: "2099-10-20", decide_by: "2099-10-17" })] });
    expect(body()).toContain("Decide by Oct 17");
    expect(body()).toContain("Trial ends Oct 20");
    expect(body()).toContain("Still expected until you mark it Canceled");
  });

  it("names the reminder switch this device has", () => {
    render();
    openDetails();
    expect(body()).toContain('Needs "Keep Vault Spend running in the tray" turned on in Settings.');
  });

  it("says nothing about deadlines when none are recorded", () => {
    render();
    expect(body()).not.toContain("Decide by");
    expect(body()).not.toContain("Trial ends");
  });

  it("flags a charge that arrived after a cancellation", () => {
    render({
      recurring: [item({ status: "canceled", cancel_confirmed_on: "2026-10-01" })],
      matches: [match({ charged_after_cancel: true, last_paid_date: "2026-11-01", last_paid_amount: "-10.00" })],
    });
    expect(body()).toContain("Charged after you canceled it");
    // A faded, struck-through row would hide the warning it carries.
    expect(document.querySelector(".recurring-row-canceled")).toBeNull();
  });

  it("still fades a canceled item with nothing to look into", () => {
    render({ recurring: [item({ status: "canceled" })] });
    expect(document.querySelector(".recurring-row-canceled")).not.toBeNull();
  });

  it("styles every status button when it is the selected one", () => {
    const css = readFileSync(resolve("src/features/transactions/Transactions.css"), "utf8");
    for (const status of ["keep", "reviewing", "cancelling", "canceled"]) {
      expect(css).toMatch(new RegExp(`\\.status-pill-active\\.status-pill-${status}\\s*[,{]`));
    }
  });

  it("saves the details", async () => {
    const props = render();
    openDetails();
    type(field("Days of notice"), "3");
    type(field("Remind me"), "5");
    type(field("Cancel or help page"), "https://example.com/cancel");
    type(field("Note"), "Family plan");
    await save();
    expect(props.onSaveDetails).toHaveBeenCalledWith(1, {
      trialEndsOn: null, noticeDays: 3, remindDays: 5, cancelUrl: "https://example.com/cancel", note: "Family plan",
    });
  });

  it("refuses an address that is not a web page, and days that are not a number", async () => {
    const props = render();
    openDetails();
    type(field("Cancel or help page"), "javascript:alert(1)");
    await save();
    expect(body()).toContain("Enter a web address that starts with https:// or http://.");
    type(field("Cancel or help page"), "");
    type(field("Days of notice"), "400");
    await save();
    expect(body()).toContain("Enter a number of days from 0 to 365.");
    expect(props.onSaveDetails).not.toHaveBeenCalled();
  });

  it("opens the cancel page only when asked, and never an unsafe address", () => {
    render({ recurring: [item({ cancel_url: "https://example.com/cancel" }), item({ id: 2, cancel_url: "file:///c:/x" })] });
    expect(openUrl).not.toHaveBeenCalled();
    const links = [...container.querySelectorAll("button")].filter((b) => b.textContent === "Open cancel page");
    expect(links).toHaveLength(1);
    click(links[0]);
    expect(openUrl).toHaveBeenCalledWith("https://example.com/cancel");
  });
});

describe("calendar", () => {
  const days = (r: Recurring) => [...calendarMonth([r], 2026, 11, "2026-11-10").byDate.keys()];
  const weekly = { cadence: "weekly", anchor_date: "2026-11-02" };

  it("stops showing a canceled item from the day it was confirmed", () => {
    expect(days(item({ ...weekly, status: "canceled", cancel_confirmed_on: "2026-11-17" }))).toEqual(["2026-11-02", "2026-11-09", "2026-11-16"]);
  });

  it("shows only past dates for one canceled before the date was recorded", () => {
    expect(days(item({ ...weekly, status: "canceled" }))).toEqual(["2026-11-02", "2026-11-09"]);
  });

  it("keeps showing one that is still to be canceled", () => {
    expect(days(item({ ...weekly, status: "cancelling" }))).toHaveLength(5);
  });
});

describe("To do", () => {
  const today = new Date(2026, 9, 10);
  const items = (recurring: Recurring[], recurringMatches: RecurringMatch[] = []) =>
    attentionItems({ transactions: [], recurring, accounts: [], today, recurringMatches });

  it("asks for a decision due within a week", () => {
    const found = items([item({ decide_by: "2026-10-16" }), item({ id: 2, merchant: "Later", decide_by: "2026-10-18" })]);
    expect(found).toContainEqual({ kind: "decide_by", count: 1, label: "1 trial or renewal to decide on this week", detail: "Streamly" });
  });

  it("raises a charge after a cancellation", () => {
    const found = items([item({ status: "canceled" })], [match({ charged_after_cancel: true })]);
    expect(found).toContainEqual({
      kind: "charged_after_cancel", count: 1, label: "1 canceled item was charged again", detail: "Streamly",
    });
  });
});
