// @vitest-environment jsdom
//
// Account details opened from an account row's "Reconcile with a statement" (UAT s7.1) start at the
// reconcile card, ready to type the statement's ending balance.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountDetailView } from "./AccountDetailView";
import type { Account, AccountTransaction } from "../../shared/lib/types";
import { sampleReview } from "../statements/statementTestUtils";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(() => Promise.resolve([])) }));
// The investment chart section loads on its own and has its own tests; here it would only race the
// mocked answers (it reads its own commands), so it is left out.
vi.mock("../../shared/native/nativeDialog", () => ({ open: vi.fn(() => Promise.resolve("C:/statements/aug.pdf")) }));
vi.mock("../../shared/lib/profileUiState", () => ({ getCurrentGeneration: () => Promise.resolve(7) }));
vi.mock("../investments/AccumulationSection", () => ({ AccountAccumulationSection: () => null }));

const account: Account = { id: 7, name: "Everyday Checking", account_type: "checking", starting_balance: "100", current_balance: "123.45", institution: null, mask: null, interest_rate: null, excluded_from_debt_payoff: false, member_id: null, member_name: null, checkpoint_date: null, icon_key: null, import_flip_signs: null, hidden: false };

let host: HTMLDivElement;
let root: Root;
const scrolled = vi.fn();
beforeEach(() => {
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolled(this);
  };
  scrolled.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const show = (focus?: "reconcile") =>
  act(() => root.render(<AccountDetailView account={account} onBack={() => {}} onOpenTransactions={() => {}} onOpenPayment={() => {}} onMessage={() => {}} focus={focus} />));

describe("AccountDetailView opened to reconcile", () => {
  it("scrolls to the reconcile card and puts the cursor in the ending balance", () => {
    show("reconcile");
    expect(scrolled).toHaveBeenCalledWith(host.querySelector("[data-reconcile-card]"));
    expect(document.activeElement).toBe(host.querySelector("[data-statement-balance]"));
  });

  it("opens at the top as usual otherwise", () => {
    show();
    expect(scrolled).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(host.querySelector("[data-statement-balance]"));
  });
});

describe("AccountDetailView going back", () => {
  it("goes back on one click of Back, with no retry needed (the E2E helper repeats this click only to absorb a hosted miss)", () => {
    const onBack = vi.fn();
    act(() => root.render(<AccountDetailView account={account} onBack={onBack} onOpenTransactions={() => {}} onOpenPayment={() => {}} onMessage={() => {}} />));
    act(() => host.querySelector<HTMLButtonElement>("[data-account-back]")!.click());
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});

/** Answers each command from `answers`; anything not listed returns an empty list, as the default mock does. */
function answer(answers: Record<string, unknown>) {
  vi.mocked(invoke).mockImplementation(async (command: string) => (command in answers ? answers[command] : []));
}
const showAccount = (shown: Account) =>
  act(async () => root.render(<AccountDetailView account={shown} onBack={() => {}} onOpenTransactions={() => {}} onOpenPayment={() => {}} onMessage={() => {}} />));

describe("AccountDetailView reconciling any account", () => {
  it("asks for a starting balance on the first reconciliation and offers reconciling on a credit card", async () => {
    const card: Account = { ...account, id: 9, name: "Rewards Card", account_type: "credit" };
    answer({ last_reconciliation: null });
    await showAccount(card);

    expect(host.textContent).not.toContain("Reconciliation is for checking and savings accounts");
    expect(host.querySelector("[data-statement-start-balance]")).not.toBeNull();
    expect(host.textContent).toContain("Amount owed at the start of the statement");
    expect(host.textContent).toContain("Amount owed at the end of the statement");
  });

  it("uses plain owed-on-the-loan wording for a loan", async () => {
    answer({ last_reconciliation: null });
    await showAccount({ ...account, id: 10, name: "Mortgage", account_type: "loan" });

    expect(host.textContent).toContain("Amount you owed on the loan at the start of the statement");
    expect(host.textContent).toContain("Amount you owed on the loan at the end of the statement");
  });

  it("explains that an investment account checks its cash activity", async () => {
    answer({ last_reconciliation: null });
    await showAccount({ ...account, id: 11, name: "Brokerage", account_type: "investment" });

    expect(host.textContent).toContain("For an investment account this checks its cash activity.");
  });

  it("hides the starting balance after a previous reconciliation and says where it picks up from", async () => {
    answer({
      last_reconciliation: { statement_date: "2026-08-31", statement_balance: "1150.00" },
      reconcile_status: { starting_point: "1180.25", needs_starting_balance: false, ticked_change: "0", ticked_count: 0, difference: null },
    });
    await showAccount(account);

    expect(host.querySelector("[data-statement-start-balance]")).toBeNull();
    // The amount comes from the balance check for this statement's date, not the last record.
    expect(host.querySelector("[data-reconcile-picks-up]")?.textContent).toBe(
      "Picks up from your last reconciliation before this statement: $1,180.25.",
    );
    expect(vi.mocked(invoke)).toHaveBeenCalledWith("reconcile_status", {
      accountId: account.id,
      statementDate: expect.any(String),
      statementStart: null,
      statementEnd: null,
    });
  });

  it("asks for a starting balance when the statement is older than every reconciliation", async () => {
    answer({
      last_reconciliation: { statement_date: "2026-09-30", statement_balance: "1170.00" },
      reconcile_status: { starting_point: null, needs_starting_balance: true, ticked_change: "0", ticked_count: 0, difference: null },
    });
    await showAccount(account);

    expect(host.querySelector("[data-statement-start-balance]")).not.toBeNull();
    expect(host.querySelector("[data-reconcile-picks-up]")).toBeNull();
  });

  it("shows when an investment account was last reconciled by its statement", async () => {
    answer({
      last_reconciliation: { statement_date: "2026-09-30", statement_balance: null },
      reconcile_status: { starting_point: null, needs_starting_balance: true, ticked_change: "0", ticked_count: 0, difference: null },
    });
    await showAccount({ ...account, id: 11, name: "Brokerage", account_type: "investment" });

    expect(host.querySelector("[data-last-reconciled]")?.getAttribute("data-last-reconciled")).toBe("2026-09-30");
    expect(host.querySelector("[data-last-reconciled] .stat-value")?.textContent).not.toBe("Never");
    expect(host.querySelector("[data-statement-start-balance]")).not.toBeNull();
  });

  it("will not start until the first reconciliation has a starting balance", async () => {
    answer({ last_reconciliation: null });
    await showAccount(account);
    const type = (selector: string, value: string) =>
      act(async () => {
        const input = host.querySelector<HTMLInputElement>(selector)!;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    const start = () => host.querySelector<HTMLButtonElement>("[data-reconcile-start]")!;

    await type("[data-statement-balance]", "1150.00");
    expect(start().disabled).toBe(true);
    await type("[data-statement-start-balance]", "1000.00");
    expect(start().disabled).toBe(false);
  });

  it("says what is missing before reconciling can start, and how to fix a balance typed with a comma (VS-49)", async () => {
    answer({ last_reconciliation: null });
    await showAccount(account);
    const type = (selector: string, value: string) =>
      act(async () => {
        const input = host.querySelector<HTMLInputElement>(selector)!;
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    const missing = () => host.querySelector("[data-reconcile-missing]")?.textContent ?? null;
    expect(missing()).toBe("Enter the starting balance on the statement.");
    await type("[data-statement-start-balance]", "1000.00");
    expect(missing()).toBe("Enter the ending balance on the statement.");
    await type("[data-statement-balance]", "1,150.00");
    expect(host.querySelector<HTMLButtonElement>("[data-reconcile-start]")!.disabled).toBe(true);
    expect(missing()).toBe("Check the ending balance on the statement.");
    expect(host.querySelector("[data-statement-balance-problem]")!.textContent).toBe("Leave out the comma: 1150.00");
    expect(host.querySelector("[data-statement-balance]")!.getAttribute("aria-invalid")).toBe("true");
    await type("[data-statement-balance]", "1150.00");
    expect(missing()).toBeNull();
    expect(host.querySelector("[data-statement-balance-problem]")).toBeNull();
    expect(host.querySelector<HTMLButtonElement>("[data-reconcile-start]")!.disabled).toBe(false);
  });

  it("says what Finish reconciliation is waiting for while the difference isn't $0.00 (VS-68)", async () => {
    answer({
      last_reconciliation: { statement_date: "2026-09-30", statement_balance: "1170.00" },
      reconcile_status: { starting_point: "1200.00", needs_starting_balance: false, ticked_change: "0", ticked_count: 0, difference: "-25.00" },
    });
    await showAccount(account);
    await act(async () => {
      const end = host.querySelector<HTMLInputElement>("[data-statement-balance]")!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(end, "1175.00");
      end.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => host.querySelector<HTMLButtonElement>("[data-reconcile-start]")!.click());
    expect(host.querySelector<HTMLButtonElement>("[data-reconcile-finish]")!.disabled).toBe(true);
    expect(host.querySelector("[data-reconcile-finish-missing]")?.textContent).toBe(
      "Tick the transactions on your statement until the difference is $0.00.",
    );
  });

  it("checks the balance as of the statement's end date, so an older month starts from the month before it", async () => {
    answer({
      last_reconciliation: { statement_date: "2026-09-30", statement_balance: "1170.00" },
      reconcile_status: { starting_point: "1200.00", needs_starting_balance: false, ticked_change: "-50.00", ticked_count: 1, difference: "0.00" },
    });
    await showAccount(account);
    await act(async () => {
      const date = host.querySelector<HTMLInputElement>("[data-statement-date]")!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(date, "2026-08-31");
      date.dispatchEvent(new Event("input", { bubbles: true }));
      date.dispatchEvent(new Event("change", { bubbles: true }));
      const end = host.querySelector<HTMLInputElement>("[data-statement-balance]")!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(end, "1150.00");
      end.dispatchEvent(new Event("input", { bubbles: true }));
    });
    // A new end date asks again where that statement picks up from.
    expect(vi.mocked(invoke)).toHaveBeenCalledWith("reconcile_status", {
      accountId: account.id,
      statementDate: "2026-08-31",
      statementStart: null,
      statementEnd: null,
    });
    await act(async () => host.querySelector<HTMLButtonElement>("[data-reconcile-start]")!.click());

    expect(vi.mocked(invoke)).toHaveBeenCalledWith("reconcile_status", {
      accountId: account.id,
      statementDate: "2026-08-31",
      statementStart: null,
      statementEnd: "1150.00",
    });
  });
});

const setInput = (selector: string, value: string) => {
  const el = host.querySelector<HTMLInputElement>(selector)!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
};

describe("AccountDetailView statement upload", () => {
  it("offers uploading a statement next to reconciling by hand, once the start date is known", async () => {
    answer({ last_reconciliation: null });
    await showAccount(account);
    const upload = host.querySelector<HTMLButtonElement>("[data-upload-statement]");
    expect(upload?.textContent).toBe("Upload a statement");
    expect(host.querySelector("[data-upload-download]")?.textContent).toBe("Use a CSV or OFX download");
    expect(upload!.disabled).toBe(true);
    await act(async () => setInput("[data-statement-period-start]", "2026-07-22"));
    expect(host.querySelector<HTMLButtonElement>("[data-upload-statement]")!.disabled).toBe(false);
  });

  it("reads the chosen statement, shows its review, and says what happened when it is finished", async () => {
    const messages: string[] = [];
    const onDataChanged = vi.fn(() => Promise.resolve());
    answer({ last_reconciliation: null });
    await act(async () =>
      root.render(
        <AccountDetailView account={account} onBack={() => {}} onOpenTransactions={() => {}} onOpenPayment={() => {}} onMessage={(t) => messages.push(t)} onDataChanged={onDataChanged} />,
      ),
    );
    await act(async () => setInput("[data-statement-period-start]", "2026-07-22"));
    await act(async () => setInput("[data-statement-date]", "2026-08-21"));
    // One line, already matched to a transaction, and the figures agree: the person can finish.
    const review = sampleReview({
      account_kind: "cash",
      learnable: false,
      starting_balance: "100.00",
      ending_balance: "92.60",
      rows: [{ index: 0, date: "2026-07-24", description: "STREAMING SERVICE", amount: "-7.40", principal: null, status: "matched", match_id: 11, possible_ids: [] }],
      app_transactions: [{ id: 11, date: "2026-07-24", description: "Streaming", amount: "-7.40", change: "-7.40" }],
    });
    vi.mocked(invoke).mockImplementation(async (command: string) => {
      if (command === "read_statement") return { token: "tok", sections: [{ index: 0, name: "Statement", row_count: 1, holding_count: 0 }], review };
      if (command === "finish_statement_reconciliation") return { reconciliation_id: 1, added: 2, layout_saved: "Riverbend" };
      if (command === "cancel_statement_review") return null;
      return [];
    });
    await act(async () => host.querySelector<HTMLButtonElement>("[data-upload-statement]")!.click());
    expect(vi.mocked(invoke)).toHaveBeenCalledWith("read_statement", { path: "C:/statements/aug.pdf", accountId: account.id, periodStart: "2026-07-22", periodEnd: "2026-08-21", generation: 7 });
    expect(document.body.querySelector("[data-statement-review]")).not.toBeNull();

    await act(async () => document.body.querySelector<HTMLButtonElement>("[data-statement-finish]")!.click());
    expect(vi.mocked(invoke)).toHaveBeenCalledWith("finish_statement_reconciliation", expect.objectContaining({ token: "tok", generation: 7 }));
    expect(messages.at(-1)).toMatch(/^Reconciled Everyday Checking through Aug 21(, 2026)?\. Added 2 transactions\. The app will recognize Riverbend statements next time\.$/);
    expect(document.body.querySelector("[data-statement-review]")).toBeNull();
    // Finishing can add transactions and change holdings, so every other view is refreshed.
    expect(onDataChanged).toHaveBeenCalledTimes(1);
  });

  it("asks which part of a statement belongs to this account when it holds several", async () => {
    answer({ last_reconciliation: null });
    await showAccount(account);
    await act(async () => setInput("[data-statement-period-start]", "2026-08-01"));
    vi.mocked(invoke).mockImplementation(async (command: string) =>
      command === "read_statement"
        ? { token: "tok", sections: [{ index: 0, name: "Savings", row_count: 0, holding_count: 0 }, { index: 1, name: "Checking", row_count: 5, holding_count: 0 }, { index: 2, name: "Brokerage", row_count: 1, holding_count: 1 }], review: null }
        : [],
    );
    await act(async () => host.querySelector<HTMLButtonElement>("[data-upload-statement]")!.click());
    expect(document.body.querySelector("[data-statement-section='1']")?.textContent).toContain("Checking (5 transactions)");
    expect(document.body.querySelector("[data-statement-section='2']")?.textContent).toContain("Brokerage (1 transaction, 1 holding)");
  });

  it("shows why reading failed under the buttons and stays on the page", async () => {
    answer({ last_reconciliation: null });
    await showAccount(account);
    await act(async () => setInput("[data-statement-period-start]", "2026-08-01"));
    vi.mocked(invoke).mockImplementation(async (command: string) => {
      if (command === "read_statement") throw "This PDF is a picture of the statement, so the app can't read its text.";
      return [];
    });
    await act(async () => host.querySelector<HTMLButtonElement>("[data-upload-statement]")!.click());
    expect(host.querySelector("[data-statement-error]")?.textContent).toContain("picture of the statement");
  });
});

describe("AccountDetailView transaction display limit", () => {
  const txn = (id: number, over: Partial<AccountTransaction> = {}): AccountTransaction => ({
    id, date: "2026-09-01", description: `Txn ${id}`, amount: "-1.00", category: null, cleared: false,
    payment_source_id: null, payment_source_account_id: null, payment_source_account_name: null, payment_source_date: null, ...over,
  });
  const many = (count: number) => Array.from({ length: count }, (_, i) => txn(i + 1));
  const rows = () => host.querySelectorAll("[data-account-transaction-row]");
  const shown = () => host.querySelector("[data-account-ledger-shown]")?.textContent;
  const showMore = () => host.querySelector<HTMLButtonElement>("[data-account-show-more]");
  const keyed = (shownAccount: Account, onOpenPayment: (id: number) => void = () => {}) => (
    <AccountDetailView key={shownAccount.id} account={shownAccount} onBack={() => {}} onOpenTransactions={() => {}} onOpenPayment={onOpenPayment} onMessage={() => {}} />
  );
  const showKeyed = (shownAccount: Account, onOpenPayment?: (id: number) => void) => act(async () => root.render(keyed(shownAccount, onOpenPayment)));
  const choose = async (step: string) => {
    await act(async () => host.querySelector<HTMLButtonElement>(".ledger-page-size .menu-select-toggle")!.click());
    await act(async () => document.querySelector<HTMLButtonElement>(`[role=menuitemradio][data-value='${step}']`)!.click());
  };

  it("shows the first 50 of a long history by default and says so", async () => {
    answer({ list_account_transactions: many(120) });
    await showKeyed(account);
    expect(rows().length).toBe(50);
    expect(shown()).toBe("Showing 50 of 120 transactions");
    expect(host.querySelector(".ledger-page-size .menu-select-toggle")?.getAttribute("data-value")).toBe("50");
    expect(showMore()?.textContent).toBe("Show 50 more");
    expect(host.querySelector("[data-account-ledger-shown]")?.getAttribute("aria-live")).toBe("polite");
  });

  it("keeps the newest-first order the app returns", async () => {
    answer({ list_account_transactions: many(60) });
    await showKeyed(account);
    expect(rows()[0].textContent).toContain("Txn 1");
    expect(rows()[49].textContent).toContain("Txn 50");
  });

  it("shows every row, no button, for a history smaller than the limit", async () => {
    answer({ list_account_transactions: many(7) });
    await showKeyed(account);
    expect(rows().length).toBe(7);
    expect(shown()).toBe("Showing all 7 transactions");
    expect(showMore()).toBeNull();
  });

  it("says one transaction in the singular", async () => {
    answer({ list_account_transactions: many(1) });
    await showKeyed(account);
    expect(shown()).toBe("Showing 1 transaction");
  });

  it("keeps the empty message and shows no limit controls for an empty history", async () => {
    answer({ list_account_transactions: [] });
    await showKeyed(account);
    expect(rows().length).toBe(0);
    expect(host.textContent).toContain("No transactions in this account yet.");
    expect(host.querySelector(".ledger-page-size")).toBeNull();
    expect(shown()).toBeUndefined();
  });

  it("adds a batch at a time until the partial last batch, then offers no more", async () => {
    answer({ list_account_transactions: many(120) });
    await showKeyed(account);
    await act(async () => showMore()!.click());
    expect(rows().length).toBe(100);
    expect(shown()).toBe("Showing 100 of 120 transactions");
    expect(showMore()?.textContent).toBe("Show 20 more");
    await act(async () => showMore()!.click());
    expect(rows().length).toBe(120);
    expect(shown()).toBe("Showing all 120 transactions");
    expect(showMore()).toBeNull();
    expect(rows()[119].textContent).toContain("Txn 120");
  });

  it("offers 25, 50 and 100, and a new limit starts over at that many rows", async () => {
    answer({ list_account_transactions: many(120) });
    await showKeyed(account);
    await act(async () => showMore()!.click());
    expect(rows().length).toBe(100);
    await choose("25");
    expect(rows().length).toBe(25);
    expect(shown()).toBe("Showing 25 of 120 transactions");
    expect(showMore()?.textContent).toBe("Show 25 more");
    await act(async () => showMore()!.click());
    expect(rows().length).toBe(50);
    await choose("100");
    expect(rows().length).toBe(100);
    expect(shown()).toBe("Showing 100 of 120 transactions");
  });

  it("starts a different account back at the first batch", async () => {
    answer({ list_account_transactions: many(120) });
    await showKeyed(account);
    await act(async () => showMore()!.click());
    expect(rows().length).toBe(100);
    await showKeyed({ ...account, id: 8, name: "Savings" });
    expect(rows().length).toBe(50);
    expect(shown()).toBe("Showing 50 of 120 transactions");
  });

  it("keeps how far the person opened when the transactions reload, and follows the new total", async () => {
    answer({
      list_account_transactions: many(120),
      last_reconciliation: null,
      reconcile_status: { starting_point: "0", needs_starting_balance: false, ticked_change: "0", ticked_count: 0, difference: "0.00" },
      finish_reconciliation: true,
    });
    await showKeyed(account);
    await act(async () => showMore()!.click());
    expect(rows().length).toBe(100);
    answer({
      list_account_transactions: many(130),
      last_reconciliation: null,
      reconcile_status: { starting_point: "0", needs_starting_balance: false, ticked_change: "0", ticked_count: 0, difference: "0.00" },
      finish_reconciliation: true,
    });
    await act(async () => setInput("[data-statement-balance]", "10.00"));
    await act(async () => host.querySelector<HTMLButtonElement>("[data-reconcile-start]")!.click());
    await act(async () => host.querySelector<HTMLButtonElement>("[data-reconcile-finish]")!.click());
    expect(rows().length).toBe(100);
    expect(shown()).toBe("Showing 100 of 130 transactions");
    expect(showMore()?.textContent).toBe("Show 30 more");
  });

  it("never changes the balance shown or the reconciliation card", async () => {
    answer({ list_account_transactions: many(120) });
    await showKeyed(account);
    const before = host.querySelector(".stats")?.textContent;
    await act(async () => showMore()!.click());
    await choose("25");
    expect(host.querySelector(".stats")?.textContent).toBe(before);
    expect(host.querySelector(".stats")?.textContent).toContain("$123.45");
    expect(host.querySelector("[data-reconcile-card]")).not.toBeNull();
  });

  it("still opens the payment and shows the cleared tick on shown rows", async () => {
    const opened: number[] = [];
    answer({
      list_account_transactions: [
        txn(1, { payment_source_id: 99, payment_source_account_name: "Checking", payment_source_date: "2026-09-01", cleared: true }),
        ...many(60).slice(1),
      ],
    });
    await showKeyed(account, (id) => opened.push(id));
    await act(async () => host.querySelector<HTMLButtonElement>(".view-payment")!.click());
    expect(opened).toEqual([99]);
    expect(rows()[0].querySelector(".dup-review-check")?.textContent).toBe("✓");
  });
});

describe("AccountDetailView statement dates", () => {
  const typeDate = (selector: string, text: string) =>
    act(async () => {
      const el = host.querySelector<HTMLInputElement>(selector)!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, text);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });

  it("does not upload or start with the old date while a date box holds half-typed text", async () => {
    answer({ last_reconciliation: null });
    await showAccount(account);
    await typeDate("[data-statement-period-start]", "2026-07-22");
    const upload = () => host.querySelector<HTMLButtonElement>("[data-upload-statement]")!;
    const download = () => host.querySelector<HTMLButtonElement>("[data-upload-download]")!;
    expect(upload().disabled).toBe(false);
    await typeDate("[data-statement-date]", "08/2");
    expect(upload().disabled).toBe(true);
    expect(download().disabled).toBe(true);
    expect(host.querySelector<HTMLButtonElement>("[data-reconcile-start]")!.disabled).toBe(true);
    await typeDate("[data-statement-date]", "2026-08-21");
    expect(upload().disabled).toBe(false);
  });

  it("names both date boxes with real labels", async () => {
    answer({ last_reconciliation: null });
    await showAccount(account);
    for (const [name, selector] of [["Statement start date", "[data-statement-period-start]"], ["Statement end date", "[data-statement-date]"]]) {
      const label = [...host.querySelectorAll("label")].find((l) => l.textContent === name)!;
      expect(label.htmlFor).toBe(host.querySelector<HTMLInputElement>(selector)!.id);
    }
  });
});

describe("AccountDetailView headline figures", () => {
  const statLabels = () => [...host.querySelectorAll(".stat")].map((s) => [s.querySelector(".stat-label")?.textContent, s.querySelector(".stat-value")?.textContent]);
  const showAccount = (over: Partial<Account>) =>
    act(() => root.render(<AccountDetailView account={{ ...account, ...over }} onBack={() => {}} onOpenTransactions={() => {}} onOpenPayment={() => {}} onMessage={() => {}} />));

  it("calls a checking account's figure its balance", () => {
    showAccount({});
    expect(statLabels()[0]).toEqual(["Balance", "$123.45"]);
  });

  it("shows a credit card as the amount owed and the credit still available, as the Accounts list does", () => {
    showAccount({ account_type: "credit", starting_balance: "9000.00", current_balance: "7849.67" });
    expect(statLabels().slice(0, 2)).toEqual([
      ["Amount owed", "$1,150.33"],
      ["Available credit", "$7,849.67"],
    ]);
    expect(host.textContent).not.toContain("Balance$");
  });

  it("shows only the amount owed on a credit card with no limit set", () => {
    showAccount({ account_type: "credit", starting_balance: "0", current_balance: "-250.00" });
    const labels = statLabels().map(([label]) => label);
    expect(labels).toContain("Amount owed");
    expect(labels).not.toContain("Available credit");
  });

  it("shows a loan's balance as the amount owed", () => {
    showAccount({ account_type: "loan", starting_balance: "0", current_balance: "18250.00" });
    expect(statLabels()[0]).toEqual(["Amount owed", "$18,250.00"]);
  });
});

describe("AccountDetailView history chart title", () => {
  const twoMonths = [
    { date: "2026-09-01", balance: "8000.00" },
    { date: "2026-10-01", balance: "7849.67" },
  ];
  const chartTitle = () => host.querySelector(".reports-section-title")?.textContent;
  const chartCaption = () => host.querySelector("svg[role=img]")?.getAttribute("aria-label");

  it("calls a checking account's history its balance", async () => {
    answer({ account_balance_history: twoMonths, last_reconciliation: null });
    await showAccount(account);
    expect(chartTitle()).toBe("Balance over the last year");
    expect(chartCaption()).toBe("Account balance over time");
  });

  it("calls a credit card's history the credit available, since that is the figure it tracks", async () => {
    answer({ account_balance_history: twoMonths, last_reconciliation: null });
    await showAccount({ ...account, account_type: "credit", starting_balance: "9000.00" });
    expect(chartTitle()).toBe("Available credit over the last year");
    expect(chartCaption()).toBe("Available credit over time");
  });

  it("calls a loan's history the amount owed", async () => {
    answer({ account_balance_history: twoMonths, last_reconciliation: null });
    await showAccount({ ...account, account_type: "loan", starting_balance: "0" });
    expect(chartTitle()).toBe("Amount owed over the last year");
    expect(chartCaption()).toBe("Amount owed over time");
  });
});

describe("AccountDetailView history on a phone", () => {
  afterEach(() => vi.restoreAllMocks());

  it("says the chart starts at the first change, not a year ago", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("iPhone");
    answer({
      account_balance_history: [
        { date: "2026-01-31", balance: "0" },
        { date: "2026-11-30", balance: "0" },
        { date: "2026-12-21", balance: "50" },
      ],
    });
    await showAccount(account);
    expect(host.textContent).toContain("since Nov 30");
    expect(host.textContent).not.toContain("over the last year");
  });
});
