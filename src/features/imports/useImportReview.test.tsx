// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { useImportReview } from "./useImportReview";
import type { ColumnInspection, ColumnMap } from "../../shared/lib/columnMapping";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MAP: ColumnMap = { date: 0, description: 1, amount: { kind: "single", column: 2 } };
const MAP2: ColumnMap = { date: 0, description: 2, amount: { kind: "single", column: 1 } };
const INSPECTION: ColumnInspection = {
  status: "needs_mapping",
  headers: ["Posted", "Memo", "Amt"],
  sample_rows: [["2026-01-02", "Coffee", "-4.50"]],
  missing: ["date", "description", "amount"],
  guess: { date: null, description: null, amount: null, debit: null, credit: null },
  map: null,
};
const PREVIEW = { rows: [{ index: 0, is_duplicate: false, matched_category: "Food", category: null, suggestion: null }], unmatched_categories: [], review_token: "t", choice_below: 0.5 };

describe("useImportReview column map", () => {
  let cleanup: (() => void) | null = null;
  afterEach(() => cleanup?.());

  function mount(call: (command: string, args?: Record<string, unknown>) => Promise<unknown>, setStatus: (text: string, kind?: string) => void = () => undefined) {
    let api!: ReturnType<typeof useImportReview>;
    function Probe() {
      api = useImportReview({
        accounts: [],
        busy: false,
        setBusy: () => undefined,
        setStatus: setStatus as never,
        refresh: async () => undefined,
        onImported: () => undefined,
        call: call as never,
      });
      return null;
    }
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    act(() => root.render(<Probe />));
    cleanup = () => {
      act(() => root.unmount());
      container.remove();
    };
    return () => api;
  }

  it("seeds only remembered mappings whose destination still exists", async () => {
    const call = vi.fn(async (command: string) => command === "list_categories" ? ["Food"] : {
      ...PREVIEW,
      unmatched_categories: [{ name: "BANK FOOD", count: 1, remembered_category: "Food" }, { name: "BANK OLD", count: 1, remembered_category: "Deleted" }],
    });
    const api = mount(call);
    await act(async () => api().begin("C:/bank.csv", false, 7));
    expect(api().importCategoryChoices).toEqual({ "BANK FOOD": { action: "map_to", category: "Food" }, "BANK OLD": { action: "skip" } });
  });

  it("sends the column map with the first preview, the retry preview and the commit", async () => {
    let commits = 0;
    const call = vi.fn(async (command: string, _args?: Record<string, unknown>) => {
      if (command === "commit_import") {
        commits += 1;
        if (commits === 1) throw new Error("File changed.");
        return { inserted: 1, inserted_ids: [], auto_linked: 0, row_errors: 0 };
      }
      if (command === "list_categories") return [];
      return PREVIEW;
    });
    const api = mount(call);
    await act(async () => api().begin("C:/bank.csv", false, 7, MAP, { inspection: INSPECTION, source: "chosen" }));
    expect(call).toHaveBeenCalledWith("preview_import", {
      path: "C:/bank.csv",
      invertAmounts: false,
      accountId: 7,
      columnMap: MAP,
      columnHeaders: ["Posted", "Memo", "Amt"],
    });

    await act(async () => api().confirmPendingImport());
    const commit = call.mock.calls.find(([c]) => c === "commit_import")![1] as Record<string, unknown>;
    expect(commit.columnMap).toEqual(MAP);
    expect(commit.columnHeaders).toEqual(["Posted", "Memo", "Amt"]);
    const previews = call.mock.calls.filter(([c]) => c === "preview_import");
    expect(previews).toHaveLength(2); // the retry after the failed commit
    expect(previews[1][1]).toMatchObject({ columnMap: MAP });
  });

  it("changing the columns reads the file again with the new map and keeps the account and the sign choice", async () => {
    const call = vi.fn(async (_command: string, _args?: Record<string, unknown>) => PREVIEW);
    const api = mount(call);
    await act(async () => api().begin("C:/bank.csv", true, 7, MAP, { inspection: INSPECTION, source: "saved" }));
    expect(api().pendingImport?.columns?.source).toBe("saved");
    // The picker starts from the columns in use.
    expect(api().columnsToChange()?.guess).toMatchObject({ date: 0, description: 1, amount: 2 });
    await act(async () => api().changeColumns(MAP2));
    expect(call).toHaveBeenLastCalledWith("preview_import", {
      path: "C:/bank.csv",
      invertAmounts: true,
      accountId: 7,
      columnMap: MAP2,
      columnHeaders: ["Posted", "Memo", "Amt"],
    });
    expect(api().pendingImport).toMatchObject({ columnMap: MAP2, defaultAccountId: 7, invertAmounts: true });
    expect(api().pendingImport?.columns?.source).toBe("chosen");
    expect(api().columnsToChange()?.guess).toMatchObject({ description: 2, amount: 1 });
  });

  it("keeps the review as it was, and says why, when the new columns can't be read", async () => {
    let fail = false;
    const call = vi.fn(async (_command: string, _args?: Record<string, unknown>) => {
      if (fail) throw new Error("Pick a different column for each question.");
      return PREVIEW;
    });
    const api = mount(call);
    await act(async () => api().begin("C:/bank.csv", false, 7, MAP, { inspection: INSPECTION, source: "saved" }));
    fail = true;
    await act(async () => api().changeColumns(MAP2));
    expect(api().pendingImport?.columnMap).toEqual(MAP);
    expect(api().pendingImport?.columns?.source).toBe("saved");
    expect(api().notice).toBe("Pick a different column for each question.");
  });

  it("offers nothing to change when the import had no column choice", async () => {
    const api = mount(vi.fn(async () => PREVIEW));
    await act(async () => api().begin("C:/bank.csv", false, 7, null));
    expect(api().columnsToChange()).toBeNull();
  });

  it("sends null when no mapping was needed", async () => {
    const call = vi.fn(async (_command: string, _args?: Record<string, unknown>) => PREVIEW);
    const api = mount(call);
    await act(async () => api().begin("C:/bank.csv", false, 7, null));
    expect(call).toHaveBeenCalledWith("preview_import", expect.objectContaining({ columnMap: null, columnHeaders: null }));
  });

  it("tells a finished import with unimportable rows as a success, saying the review listed why", async () => {
    const setStatus = vi.fn();
    const call = vi.fn(async (command: string, _args?: Record<string, unknown>) => command === "commit_import"
      ? { inserted: 6, inserted_ids: [], auto_linked: 0, row_errors: 1 }
      : PREVIEW);
    const api = mount(call, setStatus);
    await act(async () => api().begin("C:/bank.csv", false, 7));
    await act(async () => api().confirmPendingImport());
    expect(setStatus).toHaveBeenLastCalledWith("Imported 6 transactions — 1 row couldn't be imported (the review listed why)", "success");
  });

  it("uses an info message, not an error, when nothing was imported and rows couldn't be", async () => {
    const setStatus = vi.fn();
    const call = vi.fn(async (command: string, _args?: Record<string, unknown>) => command === "commit_import"
      ? { inserted: 0, inserted_ids: [], auto_linked: 0, row_errors: 2 }
      : PREVIEW);
    const api = mount(call, setStatus);
    await act(async () => api().begin("C:/bank.csv", false, 7));
    await act(async () => api().confirmPendingImport());
    expect(setStatus).toHaveBeenLastCalledWith("Imported 0 transactions — 2 rows couldn't be imported (the review listed why)", "info");
  });

  it("sends an explicit selection of the default account instead of reverting to the CSV account", async () => {
    const call = vi.fn(async (command: string, _args?: Record<string, unknown>) => command === "commit_import"
      ? { inserted: 1, inserted_ids: [], auto_linked: 0, row_errors: 0 }
      : command === "suggest_import_matches" ? [] : { ...PREVIEW, rows: [{ ...PREVIEW.rows[0], account_name: "CSV Card" }] });
    const api = mount(call);
    await act(async () => api().begin("C:/bank.csv", false, 7));
    await act(async () => { void api().setImportRowAccount(0, 8); });
    await act(async () => api().setImportRowAccount(0, 7));
    await act(async () => api().confirmPendingImport());
    expect(call).toHaveBeenCalledWith("commit_import", expect.objectContaining({ accountOverrides: { 0: 7 } }));
  });

  const found = (id: number) => ({ transaction_id: id, date: "2026-01-03", description: "Coffee", amount: "-6.50", categorized: false });
  const suggested = (id: number | null) => ({ ...PREVIEW, rows: [{ ...PREVIEW.rows[0], account_name: null, hand_match: id === null ? null : found(id) }] });

  it("sends the answered match and says how many were matched", async () => {
    const setStatus = vi.fn();
    const call = vi.fn(async (command: string, _args?: Record<string, unknown>) => command === "commit_import"
      ? { inserted: 1, matched: 2, inserted_ids: [], auto_linked: 0, row_errors: 0 }
      : suggested(10));
    const api = mount(call, setStatus);
    await act(async () => api().begin("C:/bank.csv", false, 7));
    await act(async () => api().confirmPendingImport());
    expect(call.mock.calls.some(([c]) => c === "commit_import")).toBe(false); // not answered yet
    act(() => api().answerMatch(0, "same"));
    await act(async () => api().confirmPendingImport());
    expect(call).toHaveBeenCalledWith("commit_import", expect.objectContaining({ matches: { 0: 10 } }));
    expect(setStatus).toHaveBeenLastCalledWith("Imported 1 transaction — matched 2 with ones you added", "success");
  });

  it("asks again for suggestions when a row's account changes, and ignores a late older reply", async () => {
    const replies: ((value: unknown) => void)[] = [];
    const call = vi.fn((command: string, _args?: Record<string, unknown>) => command === "suggest_import_matches"
      ? new Promise((resolve) => replies.push(resolve))
      : Promise.resolve(command === "list_categories" ? [] : suggested(10)));
    const api = mount(call);
    await act(async () => api().begin("C:/bank.csv", false, 7));
    act(() => api().answerMatch(0, "same"));
    await act(async () => { void api().setImportRowAccount(0, 8); });
    await act(async () => { void api().setImportRowAccount(0, 9); });
    expect(call).toHaveBeenLastCalledWith("suggest_import_matches", {
      path: "C:/bank.csv", batchId: null, invertAmounts: false, defaultAccountId: 7, accountOverrides: { 0: 9 }, columnMap: null,
    });
    expect(api().matching).toBe(true);
    await act(async () => replies[1]([{ index: 0, hand_match: found(12) }]));
    await act(async () => replies[0]([{ index: 0, hand_match: found(11) }]));
    expect(api().pendingImport?.preview.rows[0].hand_match?.transaction_id).toBe(12);
    expect(api().matchAnswers.size).toBe(0);
    expect(api().matching).toBe(false);
    expect(api().accountOverrides.get(0)).toBe(9);
  });

  it("keeps an answer through a refused import only while the same transaction is suggested", async () => {
    for (const [again, kept] of [[10, 1], [11, 0]]) {
      let previews = 0;
      const call = vi.fn(async (command: string, _args?: Record<string, unknown>) => {
        if (command === "commit_import") throw new Error("Changed.");
        if (command === "list_categories") return [];
        previews += 1;
        return suggested(previews === 1 ? 10 : again);
      });
      const api = mount(call);
      await act(async () => api().begin("C:/bank.csv", false, 7));
      act(() => api().answerMatch(0, "same"));
      await act(async () => api().confirmPendingImport());
      expect(api().matchAnswers.size).toBe(kept);
      cleanup?.();
      cleanup = null;
    }
  });
});
