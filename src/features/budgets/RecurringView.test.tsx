// @vitest-environment jsdom
//
// Recurring page (s10): two totals (bills and income) with the yearly figure as small text under
// each, instead of four equal tiles; cadence written the way people say it ("Yearly", "Every 2
// weeks") everywhere it shows.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));

import { RecurringView } from "./RecurringView";
import { projectOccurrencesInMonth } from "./recurringFigures";
import type { Recurring } from "../../shared/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function item(over: Partial<Recurring>): Recurring {
  return {
    id: 1,
    merchant: "Iron Works Gym",
    category: null,
    amount: "-45.00",
    cadence: "monthly",
    anchor_date: "2026-10-01",
    next_date: "2099-11-01",
    account_id: null,
    account_name: null,
    member_id: null,
    member_name: null,
    status: "keep",
    ...over,
  };
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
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
    recurring: [],
    matches: [],
    totals: { monthly_expense: "3321.00", annual_expense: "39852.00", monthly_income: "2450.00", annual_income: "29400.00" },
    candidates: [],
    accounts: [],
    familyMembers: [],
    categoryIconMap: {},
    layoutWidgets: [],
    onPinWidget: vi.fn(),
    onCreate: vi.fn(),
    onUpdate: vi.fn(),
    onDelete: vi.fn(),
    onSetStatus: vi.fn(),
    onSaveDetails: vi.fn(async () => true),
    onAddCandidate: vi.fn(),
    onDismissCandidate: vi.fn(),
    onIgnorePriceChange: vi.fn(async () => {}),
    ...over,
  };
  act(() => root.render(<RecurringView {...props} />));
  return props;
}

const text = (el: Element | null) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("RecurringView starting view (VS-121)", () => {
  const activeToggle = () => text(container.querySelector('[aria-label="List or calendar view"] .view-toggle-active'));

  it.each([
    [undefined, "List"],
    ["list", "List"],
    ["calendar", "Calendar"],
    ["audit", "Audit"],
  ] as const)("opens on %s as %s", (initialView, label) => {
    render({ initialView, recurring: [item({})] });
    expect(activeToggle()).toBe(label);
  });
});

describe("RecurringView Pin to Dashboard buttons (VS-121)", () => {
  const pins = [
    ["recurring_totals", "Bills and income totals", "list"],
    ["upcoming_bills", "Upcoming bills", "list"],
    ["bill_audit", "Bill costs", "audit"],
    ["bill_calendar", "Bill calendar", "calendar"],
  ] as const;
  const pin = (id: string) => container.querySelector<HTMLElement>(`[data-pin-row="${id}"]`);

  it.each(pins)("pins %s from a button captioned %s", (id, caption, initialView) => {
    const props = render({ initialView, recurring: [item({})] });
    expect(pin(id)!.textContent).toBe(`${caption}Pin to Dashboard`);
    expect(pin(id)!.classList.contains("no-print")).toBe(true);
    act(() => pin(id)!.querySelector("button")!.click());
    expect(props.onPinWidget).toHaveBeenCalledWith(id);
  });

  it.each(pins)("shows Pinned for %s once it is on the Dashboard", (id, caption, initialView) => {
    render({ initialView, layoutWidgets: [id] });
    expect(pin(id)!.textContent).toBe(`${caption}Pinned ✓`);
  });

  it("offers the List and Audit pins only on their own view", () => {
    render({ initialView: "calendar" });
    expect([pin("recurring_totals") !== null, pin("upcoming_bills"), pin("bill_audit")]).toEqual([true, null, null]);
    for (const initialView of ["list", "audit"] as const) {
      act(() => root.unmount());
      root = createRoot(container);
      render({ initialView });
      expect(pin("bill_calendar")).toBeNull();
    }
  });
});

describe("RecurringView totals", () => {
  it("shows two neutral tiles, a month in large text and the year in small text", () => {
    render();
    const tiles = [...container.querySelectorAll(".stats .stat")];
    expect(tiles).toHaveLength(2);
    const [bills, income] = tiles;
    for (const tile of tiles) expect(tile.classList.contains("tint-neutral")).toBe(true);

    expect(text(bills.querySelector(".stat-label"))).toBe("Bills");
    expect(text(bills.querySelector(".stat-value"))).toBe("$3,321.00 a month");
    expect(text(bills.querySelector(".stat-sub"))).toBe("$39,852.00 a year");

    expect(text(income.querySelector(".stat-label"))).toBe("Income");
    expect(text(income.querySelector(".stat-value"))).toBe("$2,450.00 a month");
    expect(text(income.querySelector(".stat-sub"))).toBe("$29,400.00 a year · estimate");
  });

  it("puts each tile's label before its value", () => {
    render();
    const first = container.querySelector(".stats .stat")!;
    const children = [...first.children].map((c) => c.className);
    expect(children.indexOf("stat-label")).toBeLessThan(children.findIndex((c) => c.startsWith("stat-value")));
  });
});

describe("RecurringView cadence labels", () => {
  it("writes cadences the way people say them, never as lowercase codes", () => {
    render({
      recurring: [
        item({ id: 1, cadence: "monthly" }),
        item({ id: 2, merchant: "Car insurance", cadence: "annual" }),
        item({ id: 3, merchant: "Payroll", amount: "1650.00", cadence: "biweekly" }),
      ],
    });
    const badges = [...container.querySelectorAll(".confidence-badge")].map((b) => text(b));
    expect(badges).toContain("Monthly");
    expect(badges).toContain("Yearly");
    expect(badges).toContain("Every 2 weeks");
    for (const b of badges) expect(b).not.toMatch(/^(weekly|biweekly|monthly|annual)$/);
  });

  it("writes a suggestion's cadence the same way", () => {
    render({
      candidates: [{ merchant: "Hulu", category: null, amount: "-17.99", cadence: "biweekly", anchor_date: "2026-09-01", occurrence_count: 4 }],
    });
    expect(text(container.querySelector(".suggested-row"))).toContain("Every 2 weeks · seen 4 times");
  });
});

describe("RecurringView edit row date", () => {
  const editRow = () => {
    act(() => [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Edit")!.click());
    return container.querySelector<HTMLElement>("tr:has(.row-edit-input)")!;
  };
  const typeInto = (input: HTMLInputElement, text: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const save = (row: HTMLElement) => [...row.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Save")!;

  it("will not save while the next due date is half typed, instead of saving the old date", () => {
    const props = render({ recurring: [item({ anchor_date: "2026-10-01" })] });
    const row = editRow();
    const box = row.querySelector<HTMLInputElement>("input.date-field-input")!;
    expect(box.value).toBe("10/01/2026");
    typeInto(box, "10/1");
    expect(save(row).disabled).toBe(true);
    act(() => save(row).click());
    expect(props.onUpdate).not.toHaveBeenCalled();
  });

  it("says what is missing instead of only greying out Save (VS-49)", () => {
    const props = render({ recurring: [item({ anchor_date: "2026-10-01" })] });
    const row = editRow();
    const note = () => row.querySelector("[data-recurring-missing]")?.textContent ?? null;
    const name = row.querySelector<HTMLInputElement>("input.row-edit-input")!;
    const amount = row.querySelector<HTMLInputElement>("input.amount-edit-input")!;
    const date = () => row.querySelector<HTMLInputElement>("input.date-field-input")!;
    expect(note()).toBeNull();
    typeInto(name, " ");
    expect(note()).toBe("Enter a name.");
    typeInto(name, "Hulu");
    typeInto(amount, "");
    expect(note()).toBe("Enter an amount.");
    typeInto(amount, "1,200");
    expect(note()).toBe("Leave out the comma: 1200");
    expect(save(row).disabled).toBe(true);
    typeInto(amount, "1200");
    typeInto(date(), "10/1");
    expect(note()).toBe("Enter the whole next due date.");
    typeInto(date(), "10/15/2026");
    expect(note()).toBeNull();
    act(() => save(row).click());
    expect(props.onUpdate).toHaveBeenCalled();
  });

  it("saves the new date once it is complete", () => {
    const props = render({ recurring: [item({ anchor_date: "2026-10-01" })] });
    const row = editRow();
    const box = row.querySelector<HTMLInputElement>("input.date-field-input")!;
    typeInto(box, "10/1");
    typeInto(box, "10/15/2026");
    expect(save(row).disabled).toBe(false);
    act(() => save(row).click());
    expect(props.onUpdate).toHaveBeenCalledTimes(1);
    expect(vi.mocked(props.onUpdate).mock.calls[0][5]).toBe("2026-10-15");
  });
});

describe("RecurringView add form says what is missing (VS-68)", () => {
  const typeInto = (input: HTMLInputElement, text: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

  it("names the first thing missing, the same way as the edit row, until Save can go", () => {
    const props = render();
    act(() => [...container.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Add recurring")!.click());
    const form = container.querySelector<HTMLFormElement>("form.bucket-new-form")!;
    const note = () => form.querySelector("[data-recurring-add-missing]")?.textContent ?? null;
    const save = () => [...form.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Save")!;
    const amount = form.querySelector<HTMLInputElement>('input[placeholder="Amount (negative = bill)"]')!;
    expect(save().disabled).toBe(true);
    expect(note()).toBe("Enter a name.");
    expect(amount.getAttribute("aria-invalid")).not.toBe("true");
    typeInto(form.querySelector<HTMLInputElement>('input[placeholder=\'e.g. "Netflix"\']')!, "Netflix");
    expect(note()).toBe("Enter an amount.");
    typeInto(amount, "-1,200");
    expect(note()).toBe("Leave out the comma: -1200");
    expect(amount.getAttribute("aria-invalid")).toBe("true");
    typeInto(amount, "-15.49");
    expect(note()).toBe("Enter the whole next due date.");
    typeInto(form.querySelector<HTMLInputElement>("input.date-field-input")!, "12/01/2026");
    expect(note()).toBeNull();
    act(() => save().click());
    expect(props.onCreate).toHaveBeenCalledTimes(1);
  });
});

describe("RecurringView calendar projection", () => {
  it("keeps a monthly item on its original day after a short month", () => {
    const item = { anchor_date: "2026-01-31", cadence: "monthly" };
    expect(projectOccurrencesInMonth(item, 2026, 2)).toEqual(["2026-02-28"]);
    expect(projectOccurrencesInMonth(item, 2026, 3)).toEqual(["2026-03-31"]);
    expect(projectOccurrencesInMonth(item, 2026, 4)).toEqual(["2026-04-30"]);
    expect(projectOccurrencesInMonth(item, 2026, 5)).toEqual(["2026-05-31"]);
    expect(projectOccurrencesInMonth(item, 2028, 2)).toEqual(["2028-02-29"]);
    expect(projectOccurrencesInMonth(item, 2028, 3)).toEqual(["2028-03-31"]);
  });

  it("returns a yearly 29 February item to the 29th in the next leap year", () => {
    const item = { anchor_date: "2024-02-29", cadence: "annual" };
    expect(projectOccurrencesInMonth(item, 2025, 2)).toEqual(["2025-02-28"]);
    expect(projectOccurrencesInMonth(item, 2027, 2)).toEqual(["2027-02-28"]);
    expect(projectOccurrencesInMonth(item, 2028, 2)).toEqual(["2028-02-29"]);
    expect(projectOccurrencesInMonth(item, 2028, 3)).toEqual([]);
  });

  it("still lands weekly and every-2-weeks items on their usual dates", () => {
    expect(projectOccurrencesInMonth({ anchor_date: "2026-11-02", cadence: "weekly" }, 2026, 11)).toEqual([
      "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30",
    ]);
    expect(projectOccurrencesInMonth({ anchor_date: "2026-11-02", cadence: "biweekly" }, 2026, 12)).toEqual(["2026-12-14", "2026-12-28"]);
  });

  it("shows nothing before the first due date", () => {
    expect(projectOccurrencesInMonth({ anchor_date: "2026-11-15", cadence: "monthly" }, 2026, 10)).toEqual([]);
  });
});

describe("RecurringView price change in Suggested", () => {
  const hulu = item({ id: 7, merchant: "Hulu", amount: "-14.99", category: "Subscriptions" });
  const change = { recurring_id: 7, state: "paid", price_change: { from: "-14.99", to: "-17.99" } } as unknown as ComponentProps<typeof RecurringView>["matches"][number];
  const suggested = () => [...container.querySelectorAll(".card")].find((c) => c.querySelector(".reports-section-title")?.textContent === "Suggested") ?? null;

  it("lists the price change inside Suggested, and still keeps the banner", () => {
    render({ recurring: [hulu], matches: [change] });
    const row = suggested()!.querySelector<HTMLElement>("[data-suggested-price-change]")!;
    expect(row.dataset.suggestedPriceChange).toBe("Hulu");
    expect(text(row)).toContain("Hulu");
    expect(text(row)).toContain("Price changed from $14.99 to $17.99");
    const banner = container.querySelector("[data-price-alerts]")!;
    expect(text(banner)).toContain("1 price change to review");
    const shortcut = banner.querySelector("button")!;
    expect(text(shortcut)).toBe("Review price changes");
    act(() => shortcut.click());
    expect(document.activeElement).toBe(suggested()!.querySelector("h3"));
    expect(text(document.activeElement)).toBe("Price changes");
    expect(banner.querySelectorAll("button")).toHaveLength(1);
  });

  it("counts the price change in the page subtitle, so it matches what Suggested lists", () => {
    render({ recurring: [hulu], matches: [change] });
    expect(text(container.querySelector(".view-sub"))).toContain("1 suggestion to review");
    expect(text(container.querySelector(".view-sub"))).not.toContain("nothing flagged");
  });

  it("offers one Ignore and Update pair for the change, and sends Ignore with the original amounts", async () => {
    const props = render({ recurring: [hulu], matches: [change] });
    const row = suggested()!.querySelector<HTMLElement>("[data-suggested-price-change]")!;
    const buttons = [...row.querySelectorAll("button")];
    expect(buttons.map((b) => text(b))).toEqual(["Ignore", "Update to $17.99"]);
    await act(async () => buttons[0].click());
    expect(props.onIgnorePriceChange).toHaveBeenCalledWith(7, "-14.99", "-17.99");
  });

  it("updates the amount on file from the Suggested row", async () => {
    const props = render({ recurring: [hulu], matches: [change] });
    const update = [...suggested()!.querySelectorAll<HTMLButtonElement>("[data-suggested-price-change] button")][1];
    await act(async () => update.click());
    expect(props.onUpdate).toHaveBeenCalledWith(7, "Hulu", "Subscriptions", "-17.99", "monthly", "2026-10-01", null, null);
  });

  it("labels new suggestions separately and counts two independent price changes", () => {
    const secondBill = item({ id: 8, merchant: "Internet", amount: "-60" });
    const secondChange = { ...change, recurring_id: 8, price_change: { from: "-60", to: "-65" } };
    const candidates = [{ merchant: "Coffee Club", category: null, amount: "-8", cadence: "monthly", anchor_date: "2026-10-01", occurrence_count: 3 }];
    render({ recurring: [hulu, secondBill], matches: [change, secondChange], candidates });
    expect([...suggested()!.querySelectorAll("h3")].map(text)).toEqual(["Price changes", "New recurring suggestions"]);
    expect(suggested()!.querySelectorAll("[data-suggested-price-change]")).toHaveLength(2);
    expect(text(container.querySelector(".view-sub"))).toContain("3 suggestions to review");
    expect(text(container.querySelector("[data-price-alerts]"))).toContain("2 price changes to review");

    render({ recurring: [{ ...hulu, amount: "-17.99" }, secondBill], matches: [change, secondChange], candidates });
    expect(suggested()!.querySelectorAll("[data-suggested-price-change]")).toHaveLength(1);
    expect(text(suggested()!.querySelector("[data-suggested-price-change]"))).toContain("Internet");
    expect(text(container.querySelector("[data-price-alerts]"))).toContain("1 price change to review");

    render({ recurring: [{ ...hulu, amount: "-17.99" }, secondBill], matches: [change], candidates });
    expect(container.querySelector("[data-price-alerts]")).toBeNull();
    expect([...suggested()!.querySelectorAll("h3")].map(text)).toEqual(["New recurring suggestions"]);
    expect(text(container.querySelector(".view-sub"))).toContain("1 suggestion to review");
  });

  describe("keyboard focus after a price change is resolved", () => {
    const secondBill = item({ id: 8, merchant: "Internet", amount: "-60" });
    const secondChange = { ...change, recurring_id: 8, price_change: { from: "-60", to: "-65" } } as unknown as ComponentProps<typeof RecurringView>["matches"][number];
    const candidates = [{ merchant: "Coffee Club", category: null, amount: "-8", cadence: "monthly", anchor_date: "2026-10-01", occurrence_count: 3 }];
    const hulued = { ...hulu, amount: "-17.99" };
    const firstButton = (merchant: string) => container.querySelector<HTMLButtonElement>(`[data-suggested-price-change="${merchant}"] button`)!;
    const focusIgnore = (merchant: string) => act(() => firstButton(merchant).focus());

    it("moves to the next price change's first button when one in the middle is resolved", () => {
      render({ recurring: [hulu, secondBill], matches: [change, secondChange] });
      focusIgnore("Hulu");
      expect(document.activeElement).toBe(firstButton("Hulu"));
      render({ recurring: [hulued, secondBill], matches: [change, secondChange] });
      expect(container.querySelector('[data-suggested-price-change="Hulu"]')).toBeNull();
      expect(document.activeElement).toBe(firstButton("Internet"));
      expect(text(document.activeElement)).toBe("Ignore");
    });

    it("moves to the previous price change when the last one is resolved", () => {
      render({ recurring: [hulu, secondBill], matches: [change, secondChange] });
      focusIgnore("Internet");
      render({ recurring: [hulu, { ...secondBill, amount: "-65" }], matches: [change, secondChange] });
      expect(document.activeElement).toBe(firstButton("Hulu"));
    });

    it("moves to the New recurring suggestions heading when no price change is left but suggestions are", () => {
      render({ recurring: [hulu], matches: [change], candidates });
      focusIgnore("Hulu");
      render({ recurring: [hulued], matches: [change], candidates });
      expect(container.querySelector("[data-price-alerts]")).toBeNull();
      expect(text(document.activeElement)).toBe("New recurring suggestions");
    });

    it("moves to the page heading when nothing at all is left to suggest", () => {
      render({ recurring: [hulu], matches: [change] });
      focusIgnore("Hulu");
      render({ recurring: [hulued], matches: [change] });
      expect(document.activeElement).toBe(container.querySelector("h1"));
      expect(text(document.activeElement)).toBe("Recurring");
    });

    it("leaves focus alone when the person has moved it somewhere else", () => {
      render({ recurring: [hulu, secondBill], matches: [change, secondChange] });
      const other = container.querySelector<HTMLButtonElement>(".view-toggle button")!;
      act(() => other.focus());
      render({ recurring: [hulued, secondBill], matches: [change, secondChange] });
      expect(document.activeElement).toBe(other);
    });
  });

  it("has no Suggested card when there is nothing to suggest and no price change", () => {
    render({ recurring: [hulu], matches: [] });
    expect(suggested()).toBeNull();
  });

  it("does not list a price change the amount on file already reflects", () => {
    render({ recurring: [item({ id: 7, merchant: "Hulu", amount: "-17.99" })], matches: [change] });
    expect(suggested()).toBeNull();
  });
});
