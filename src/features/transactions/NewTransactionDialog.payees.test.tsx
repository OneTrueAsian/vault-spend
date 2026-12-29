// @vitest-environment jsdom
//
// VS-174: past payees are suggested while typing a new transaction, and choosing one fills its usual
// category without ever replacing a category the person picked.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (command: string) => invoke(command) }));

import { NewTransactionDialog } from "./NewTransactionDialog";
import type { Account } from "../../shared/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PAYEES = [
  { description: "Corner Cafe", category: "Dining Out" },
  { description: "Cafe Nook", category: "Shopping" },
  { description: "Old Shop", category: "Gone Category" },
];
const ACCOUNT = { id: 1, name: "Everyday Checking", account_type: "checking", current_balance: "0" } as Account;

let container: HTMLDivElement;
let root: Root;
const onSubmit = vi.fn();
const onCancel = vi.fn();

beforeEach(async () => {
  invoke.mockReset();
  onSubmit.mockReset();
  onCancel.mockReset();
  invoke.mockImplementation(async (command: string) => (command === "payee_suggestions" ? PAYEES : null));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root.render(
      <NewTransactionDialog accounts={[ACCOUNT]} categories={["Dining Out", "Shopping", "Travel"]} familyMembers={[]}
        defaultAccountId={1} budgetActuals={[]} onCancel={onCancel} onSubmit={onSubmit} />,
    );
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const description = () => document.querySelector<HTMLInputElement>('input[placeholder=\'e.g. "Coffee shop"\']')!;
const options = () => [...document.querySelectorAll<HTMLElement>('[role="listbox"] [role="option"]')];
const names = () => options().map((o) => o.textContent);

function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    input.focus();
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const press = (key: string) => act(() => void description().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));
const choose = (name: string) => act(() => options().find((o) => o.textContent === name)!.click());

function submit() {
  type(document.querySelector<HTMLInputElement>("input[data-amount-input]")!, "5");
  act(() => description().closest("form")!.requestSubmit());
}
const submittedCategory = () => onSubmit.mock.calls[0][4];

function pickCategory(label: string) {
  act(() => document.querySelector<HTMLElement>('[aria-label^="Category:"]')!.click());
  act(() => [...document.querySelectorAll<HTMLElement>('[role="menu"] button')].find((o) => o.textContent?.includes(label))!.click());
}

describe("Add transaction payee suggestions", () => {
  it("shows nothing until something is typed", () => {
    act(() => description().focus());
    expect(options()).toEqual([]);
  });

  it("lists matching payees, those that start with the typed text first", () => {
    type(description(), "cafe");
    expect(names()).toEqual(["Cafe Nook", "Corner Cafe"]);
  });

  it("fills the description and its usual category when one is chosen", () => {
    type(description(), "cor");
    choose("Corner Cafe");
    expect(description().value).toBe("Corner Cafe");
    submit();
    expect(submittedCategory()).toBe("Dining Out");
  });

  it("chooses with the keyboard without submitting the form", () => {
    type(description(), "cor");
    press("ArrowDown");
    press("Enter");
    expect(description().value).toBe("Corner Cafe");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("closes the list on Escape and leaves the dialog open", () => {
    type(description(), "cor");
    press("Escape");
    expect(options()).toEqual([]);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("never replaces a category the person picked", () => {
    pickCategory("Travel");
    type(description(), "cor");
    choose("Corner Cafe");
    submit();
    expect(submittedCategory()).toBe("Travel");
  });

  it("keeps Auto-categorize when the person picked it on purpose", () => {
    pickCategory("Travel");
    pickCategory("Auto-categorize");
    type(description(), "cor");
    choose("Corner Cafe");
    submit();
    expect(submittedCategory()).toBeNull();
  });

  it("lets a second suggestion replace the category the first one filled", () => {
    type(description(), "cor");
    choose("Corner Cafe");
    type(description(), "nook");
    choose("Cafe Nook");
    submit();
    expect(submittedCategory()).toBe("Shopping");
  });

  it("leaves Auto-categorize when the usual category no longer exists", () => {
    type(description(), "old");
    choose("Old Shop");
    submit();
    expect(submittedCategory()).toBeNull();
  });

  it("still takes a description that matches nothing", () => {
    type(description(), "Brand new place");
    submit();
    expect(onSubmit.mock.calls[0][2]).toBe("Brand new place");
  });
});
