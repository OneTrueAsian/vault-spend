// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { useTransactionBulkActions } from "./useTransactionBulkActions";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("../../shared/lib/isPhone", () => ({ isPhone: () => true }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test("undoing a category change puts back the category and who set it", async () => {
  const call = vi.fn(async () => ({ matching: 0, would_change: 0 }));
  const row = { id: 3, description: "Rent", category: "Housing", category_source: "rule", confidence: 0.6 };
  const data = { snapshot: { transactions: [row] }, call, refresh: vi.fn(), refreshRows: vi.fn(), setTransactions: vi.fn() };
  let actions!: ReturnType<typeof useTransactionBulkActions>;
  function Harness() {
    actions = useTransactionBulkActions({
      data: data as never, list: { selectedIds: new Set(), setSelectedIds: vi.fn() },
      onStatus: vi.fn(), onBusy: vi.fn(), askNewCategory: async () => null, refreshRecurring: async () => {},
    });
    return null;
  }
  const root = createRoot(document.createElement("div"));
  act(() => root.render(<Harness />));

  await act(() => actions.handleCategoryChange(3, "Travel"));
  expect(actions.categoryUndo?.text).toBe("Category changed to Travel.");
  await act(() => actions.handleUndoCategory());

  expect(call).toHaveBeenLastCalledWith("correct_category", { id: 3, category: "Housing", source: "rule", confidence: 0.6 });
  expect(actions.categoryUndo).toBeNull();
  act(() => root.unmount());
});
