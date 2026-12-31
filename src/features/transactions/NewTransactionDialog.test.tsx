// @vitest-environment jsdom
//
// Add transaction (s11): a Money out / Money in switch decides the sign instead of a typed minus
// sign; it reads Charge / Payment on a credit card or loan. A typed sign is ignored, and zero is
// refused.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => null) }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));

import { NewTransactionDialog } from "./NewTransactionDialog";
import { open } from "@tauri-apps/plugin-dialog";
import type { Account } from "../../shared/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function account(over: Partial<Account>): Account {
  return {
    id: 1,
    name: "Everyday Checking",
    account_type: "checking",
    starting_balance: "0",
    current_balance: "0",
    institution: null,
    mask: null,
    interest_rate: null,
    excluded_from_debt_payoff: false,
    member_id: null,
    member_name: null,
    checkpoint_date: null,
    icon_key: null,
    import_flip_signs: null,
    ...over,
  } as Account;
}

const ACCOUNTS = [account({}), account({ id: 2, name: "Visa", account_type: "credit" })];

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

function render(over: Partial<ComponentProps<typeof NewTransactionDialog>> = {}) {
  const props: ComponentProps<typeof NewTransactionDialog> = {
    accounts: ACCOUNTS,
    categories: [],
    familyMembers: [],
    defaultAccountId: 1,
    budgetActuals: [],
    onCancel: vi.fn(),
    onSubmit: vi.fn(),
    ...over,
  };
  act(() => root.render(<NewTransactionDialog {...props} />));
  return props;
}

const direction = () => document.querySelector<HTMLElement>('[role="radiogroup"][aria-label="Direction"]');
const radios = () => [...(direction()?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? [])];
const radio = (label: string) => radios().find((r) => r.textContent?.trim() === label);
const amountInput = () => document.querySelector<HTMLInputElement>("input[data-amount-input]");

function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function fill(amount: string) {
  type(document.querySelector<HTMLInputElement>('input[placeholder=\'e.g. "Coffee shop"\']')!, "Coffee");
  type(amountInput()!, amount);
}

function submit() {
  const form = amountInput()!.closest("form")!;
  act(() => form.requestSubmit());
}

describe("NewTransactionDialog direction switch", () => {
  it("keeps entry usable and offers Retry when optional budget hints fail", () => {
    const retry = vi.fn();
    render({ budgetReadReady: false, budgetLoading: false, budgetError: "Unavailable", onRetryBudgets: retry });
    const status = document.querySelector('[data-financial-read="Budget hints"]')!;
    expect(status.getAttribute("role")).toBe("alert");
    expect(status.textContent).toContain("could not be loaded");
    act(() => (status.querySelector("button") as HTMLButtonElement).click());
    expect(retry).toHaveBeenCalledTimes(1);
    expect(document.querySelector("input[autofocus]" ) ?? document.querySelector("input[data-amount-input]")).not.toBeNull();
  });
  it("shows a Direction switch with Money out chosen, above a 0.00 amount field", () => {
    render();
    expect(direction()).not.toBeNull();
    expect(radios().map((r) => r.textContent?.trim())).toEqual(["Money out", "Money in"]);
    expect(radio("Money out")!.getAttribute("aria-checked")).toBe("true");
    expect(radio("Money in")!.getAttribute("aria-checked")).toBe("false");
    const input = amountInput()!;
    expect(input).not.toBeNull();
    expect(input.placeholder).toBe("0.00");
    expect(input.getAttribute("inputmode")).toBe("decimal");
    expect(direction()!.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("reads Charge / Payment for a credit card account", () => {
    render();
    act(() => document.querySelector<HTMLButtonElement>('.menu-select-toggle[aria-label="Account"], .menu-select-toggle')!.click());
    const visa = [...document.querySelectorAll<HTMLElement>("[role='menuitemradio']")].find((el) => el.textContent?.includes("Visa"))!;
    act(() => visa.click());
    expect(radios().map((r) => r.textContent?.trim())).toEqual(["Charge", "Payment"]);
  });

  it("saves 50 with Money out as -50", () => {
    const props = render();
    fill("50");
    submit();
    expect(props.onSubmit).toHaveBeenCalledTimes(1);
    expect(vi.mocked(props.onSubmit).mock.calls[0][3]).toBe("-50");
  });

  it("saves a typed -50 with Money in as 50: the switch decides", () => {
    const props = render();
    act(() => radio("Money in")!.click());
    expect(radio("Money in")!.getAttribute("aria-checked")).toBe("true");
    fill("-50");
    submit();
    expect(vi.mocked(props.onSubmit).mock.calls[0][3]).toBe("50");
  });

  it("refuses zero", () => {
    const props = render();
    fill("0");
    submit();
    expect(props.onSubmit).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Enter an amount other than zero.");
  });

  it("keeps the empty and not-a-number messages", () => {
    const props = render();
    fill("");
    submit();
    expect(document.body.textContent).toContain("Enter an amount.");
    type(amountInput()!, "12abc");
    expect(document.body.textContent).toContain("That doesn't look like a number.");
    expect(props.onSubmit).not.toHaveBeenCalled();
  });
});

describe("NewTransactionDialog date box", () => {
  const dateBox = () => document.querySelector<HTMLInputElement>('input[aria-label="Date"]')!;

  it("names the date box with a real label", () => {
    render();
    const label = [...document.querySelectorAll("label")].find((l) => l.textContent === "Date")!;
    expect(label.htmlFor).toBe(dateBox().id);
    expect(label.querySelector("input, button")).toBeNull();
  });

  it("does not save with the date that was there before when the box holds half-typed text", () => {
    const props = render();
    fill("12.00");
    type(dateBox(), "10/2");
    submit();
    expect(props.onSubmit).not.toHaveBeenCalled();
    expect(dateBox().validationMessage).toMatch(/^Enter the date as /);
  });

  it("saves the date that was typed once the box holds a real date", () => {
    const props = render();
    fill("12.00");
    type(dateBox(), "10/02");
    type(dateBox(), "10/02/2026");
    submit();
    expect(props.onSubmit).toHaveBeenCalledTimes(1);
    expect(vi.mocked(props.onSubmit).mock.calls[0][1]).toBe("2026-10-02");
  });
});

describe("Add transaction with no accounts (VS-49)", () => {
  it("says to add an account first, beside the greyed-out button", () => {
    render({ accounts: [], defaultAccountId: null });
    const button = [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === "Add transaction")!;
    expect(button.disabled).toBe(true);
    expect(document.querySelector("[data-transaction-missing]")?.textContent).toBe("Add an account first, on the Accounts page.");
  });

  it("shows no note when there is an account", () => {
    render();
    expect(document.querySelector("[data-transaction-missing]")).toBeNull();
  });
});

describe("Add transaction receipts (VS-47)", () => {
  const button = (name: string) =>
    [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name);
  const names = () => [...document.querySelectorAll(".receipt-picks li span")].map((s) => s.textContent);
  async function pick(path: string | null) {
    vi.mocked(open).mockResolvedValueOnce(path as never);
    await act(async () => button("Add receipt")!.click());
  }

  it("lists the chosen files and saves them with the transaction", async () => {
    const props = render();
    await pick("C:\\slips\\till slip.png");
    await pick("/home/x/invoice.pdf");
    await pick("/home/x/invoice.pdf");
    await pick(null);
    expect(names()).toEqual(["till slip.png", "invoice.pdf"]);
    fill("12.00");
    submit();
    expect(vi.mocked(props.onSubmit).mock.calls[0][7]).toEqual(["C:\\slips\\till slip.png", "/home/x/invoice.pdf"]);
  });

  it("drops a file that is removed before saving", async () => {
    const props = render();
    await pick("/a/one.png");
    await pick("/a/two.png");
    act(() => button("Remove one.png")!.click());
    fill("12.00");
    submit();
    expect(vi.mocked(props.onSubmit).mock.calls[0][7]).toEqual(["/a/two.png"]);
  });

  it("does not list a file of a kind that can't be attached", async () => {
    render();
    await pick("C:\\slips\\cafe.webp");
    expect(names()).toEqual([]);
    expect(document.querySelector('[role="alert"]')?.textContent).toBe("cafe.webp wasn’t added. Only JPG, PNG and PDF files can be added.");
    await pick("C:\\slips\\TILL.JPEG");
    expect(names()).toEqual(["TILL.JPEG"]);
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  it("offers only pictures and PDFs", async () => {
    render();
    await pick(null);
    expect(vi.mocked(open)).toHaveBeenLastCalledWith({
      multiple: false,
      directory: false,
      filters: [{ name: "Receipts", extensions: ["jpg", "jpeg", "png", "pdf"] }],
    });
  });

  it("is not offered on a phone, which cannot attach files", () => {
    const agent = vi.spyOn(navigator, "userAgent", "get").mockReturnValue("iPhone");
    render();
    expect(button("Add receipt")).toBeUndefined();
    agent.mockRestore();
  });
});

describe("Add transaction while it is being saved", () => {
  it("cannot be sent twice", async () => {
    let finish = () => {};
    const props = render({ onSubmit: vi.fn(() => new Promise<void>((resolve) => (finish = resolve))) });
    fill("12.00");
    submit();
    submit();
    expect(props.onSubmit).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    submit();
    expect(props.onSubmit).toHaveBeenCalledTimes(2);
  });

  it("keeps the chosen files as they are while they are being attached", async () => {
    let finish = () => {};
    render({ onSubmit: vi.fn(() => new Promise<void>((resolve) => (finish = resolve))) });
    const named = (name: string) =>
      [...document.querySelectorAll<HTMLButtonElement>(".modal-panel button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name);
    vi.mocked(open).mockResolvedValueOnce("/a/one.png" as never);
    await act(async () => named("Add receipt")!.click());
    fill("12.00");
    submit();
    expect(named("Remove one.png")?.disabled).toBe(true);
    expect(named("Add receipt")?.disabled).toBe(true);
    await act(async () => finish());
  });

  it("can't be cancelled once it is being saved, because it would be added anyway", async () => {
    let finish = () => {};
    const props = render({ onSubmit: vi.fn(() => new Promise<void>((resolve) => (finish = resolve))) });
    const buttons = () => [...document.querySelectorAll<HTMLButtonElement>(".modal-panel button")];
    const named = (name: string) => buttons().find((b) => b.textContent === name);
    fill("12.00");
    submit();
    expect(named("Adding…")?.disabled).toBe(true);
    expect(named("Cancel")?.disabled).toBe(true);
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(props.onCancel).not.toHaveBeenCalled();
    await act(async () => finish());
    expect(named("Add transaction")?.disabled).toBe(false);
    expect(named("Cancel")?.disabled).toBe(false);
  });
});
