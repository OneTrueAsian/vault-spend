// @vitest-environment jsdom
// Which transactions have receipts, for the ledger's paperclip and filter (VS-47).
import { afterEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...args: unknown[]) => invoke(...args) }));

import { useReceiptIds } from "./useReceiptIds";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
afterEach(() => act(() => root.unmount()));

it("loads on mount, on reload, and when the transactions change", async () => {
  let stored = [4];
  invoke.mockImplementation(async (command: string) =>
    command === "get_transaction_context" ? { contractVersion: 1, generation: 1, sessionRevision: 1 } : [...stored],
  );
  let seen!: ReturnType<typeof useReceiptIds>;
  function Harness({ rows }: { rows: unknown }) {
    seen = useReceiptIds(rows);
    return null;
  }
  root = createRoot(document.createElement("div"));
  const first: unknown[] = [];
  await act(async () => root.render(<Harness rows={first} />));
  expect([...seen.ids]).toEqual([4]);

  stored = [4, 5];
  await act(async () => seen.reload());
  expect([...seen.ids]).toEqual([4, 5]);

  stored = [5];
  await act(async () => root.render(<Harness rows={[]} />));
  expect([...seen.ids]).toEqual([5]);
});
