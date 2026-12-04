// @vitest-environment jsdom
//
// Redesign: the auto-linked review shows both sides of every pair, as the possible-transfer review does, so a person can
// judge "Looks right" or "Unlink" from the two transactions themselves and not only from the account names.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { AutoLinkedReviewDialog } from "./AutoLinkedReviewDialog";
import type { Transaction } from "../../shared/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function txn(overrides: Partial<Transaction> & { id: number; description: string; amount: string; account_name: string }): Transaction {
  return {
    transfer_counterpart_id: null,
    date: "2026-08-10",
    category: null,
    category_source: null,
    confidence: null,
    account_id: 1,
    applied_to_debt: null,
    principal_amount: null,
    split_count: 0,
    tags: [],
    member_id: null,
    member_name: null,
    notes: null,
    ...overrides,
  } as Transaction;
}

const pair = {
  out: txn({ id: 1, description: "Move to savings", amount: "-500.00", account_name: "Checking", date: "2026-08-10" }),
  in: txn({ id: 2, description: "Deposit from checking", amount: "500.00", account_name: "Savings", date: "2026-08-11" }),
};

describe("AutoLinkedReviewDialog", () => {
  let container: HTMLDivElement;
  let root: Root;
  const onUnlink = vi.fn();
  const onLooksRight = vi.fn();

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(<AutoLinkedReviewDialog pairs={[pair]} onUnlink={onUnlink} onLooksRight={onLooksRight} onClose={() => {}} />));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = "";
    onUnlink.mockReset();
    onLooksRight.mockReset();
  });

  it("lets you open both transactions of a pair: direction, account, date, amount and description", () => {
    const details = document.body.querySelector<HTMLDetailsElement>("[data-autolink-row] ~ details, li details")!;
    expect(details).not.toBeNull();
    expect(details.querySelector("summary")!.textContent).toBe("View transactions");
    const text = details.textContent ?? "";
    expect(text).toContain("Money out · Checking");
    expect(text).toContain("Move to savings");
    expect(text).toContain("Money in · Savings");
    expect(text).toContain("Deposit from checking");
    expect(text).toContain("$500.00");
    expect(details.querySelectorAll(".transfer-review-transaction")).toHaveLength(2);
  });

  it("still unlinks and confirms a pair from its row buttons", () => {
    act(() => document.body.querySelector<HTMLButtonElement>("[data-autolink-unlink]")!.click());
    expect(onUnlink).toHaveBeenCalledWith(1);
    act(() => document.body.querySelector<HTMLButtonElement>("[data-autolink-ok]")!.click());
    expect(onLooksRight).toHaveBeenCalledWith([1]);
  });
});
