// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { EditTransactionDialog } from "./EditTransactionDialog";
import type { Transaction } from "../../shared/lib/types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test("saving passes back only what was changed", () => {
  const onSave = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const transaction = { date: "2026-11-01", description: "Spotify", amount: "-11.00" } as Transaction;
  act(() => root.render(<EditTransactionDialog transaction={transaction} onCancel={() => {}} onSave={onSave} />));

  const amount = document.querySelector<HTMLInputElement>('input[inputmode="decimal"]')!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(amount, "-11.49");
    amount.dispatchEvent(new Event("input", { bubbles: true }));
  });
  act(() => document.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());

  expect(onSave).toHaveBeenCalledWith({ amount: "-11.49" });
  act(() => root.unmount());
  host.remove();
});
