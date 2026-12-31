import { isPhone } from "../../shared/lib/isPhone";
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useAutoCancelDelete } from "../../shared/hooks/useAutoCancelDelete";
import { errorMessage } from "../../shared/lib/errorMessage";
import { fileName } from "../../shared/lib/fileName";
import { distinctMerchants, similarOfferText } from "./similarRules";
import { setLastUsedAccountId } from "../../shared/native/appStorage";
import { isTransferTransaction } from "../../shared/lib/transfers";
import type { useTransactionData } from "./useTransactionData";
import type { useTransactionList } from "./useTransactionList";
import type { StatusKind } from "../../shared/native/appTypes";

/** Owns creation, categorization, bulk selection actions and undo/review decisions. */
export function useTransactionBulkActions({ data, list, onStatus: setStatus, onBusy: setBusy, askNewCategory, refreshRecurring }: {
  data: ReturnType<typeof useTransactionData>; list: Pick<ReturnType<typeof useTransactionList>, "selectedIds" | "setSelectedIds">;
  onStatus: (message: string, kind?: StatusKind) => void; onBusy: (busy: boolean) => void;
  askNewCategory: () => Promise<string | null>; refreshRecurring: () => Promise<void>;
}) {
  const { refresh, refreshRows, setTransactions, call: callTransaction } = data;
  const transactions = data.snapshot?.transactions ?? [];
  const { selectedIds, setSelectedIds } = list;
  const [bulkTagText, setBulkTagText] = useState("");

  const [newTransactionOpen, setNewTransactionOpen] = useState(false);

  const [reviewIds, setReviewIds] = useState<Set<number> | null>(null);

  const [confirmingBulkDelete, setConfirmingBulkDelete] = useState(false);

  useAutoCancelDelete(confirmingBulkDelete, () => setConfirmingBulkDelete(false));

  const [confirmingBulkFlip, setConfirmingBulkFlip] = useState(false);

  useAutoCancelDelete(confirmingBulkFlip, () => setConfirmingBulkFlip(false));

  const [undoToast, setUndoToast] = useState<{ text: string; ids: number[] } | null>(null);

  useEffect(() => {
    if (!undoToast) return;
    const timer = setTimeout(() => setUndoToast(null), 10000);
    return () => clearTimeout(timer);
  }, [undoToast]);

  const [similarToast, setSimilarToast] = useState<{ text: string; patterns: string[]; category: string; count: number } | null>(null);

  useEffect(() => {
    if (!similarToast) return;
    const timer = setTimeout(() => setSimilarToast(null), 12000);
    return () => clearTimeout(timer);
  }, [similarToast]);

  // A phone's list is easy to mis-tap, so replacing a category can be taken back.
  const [categoryUndo, setCategoryUndo] = useState<{ text: string; id: number; previous: string; source: string | null; confidence: number | null } | null>(null);

  useEffect(() => {
    if (!categoryUndo) return;
    const timer = setTimeout(() => setCategoryUndo(null), 10000);
    return () => clearTimeout(timer);
  }, [categoryUndo]);

  async function handleUndoCategory() {
    if (!categoryUndo) return;
    const { id, previous, source, confidence } = categoryUndo;
    setCategoryUndo(null);
    setSimilarToast(null);
    try {
      await callTransaction("correct_category", { id, category: previous, source, confidence });
      await refreshRows([id]);
    } catch (e) {
      setStatus(errorMessage(e));
    }
  }

  async function handleCategoryChange(id: number, value: string) {
    if (value === "__new__") {
      const custom = await askNewCategory();
      if (!custom) return;
      value = custom;
    }

    const before = transactions.find((t) => t.id === id);
    const description = before?.description.trim();

    // optimistic update so the dropdown doesn't snap back while the call is in flight
    setTransactions((prev) =>
      prev.map((t) => (t.id === id ? { ...t, category: value, category_source: "user" } : t)),
    );
    try {
      await callTransaction("correct_category", { id, category: value });
      await refreshRows([id]);
      if (isPhone() && before?.category && before.category !== value) {
        setCategoryUndo({ text: `Category changed to ${value}.`, id, previous: before.category, source: before.category_source, confidence: before.confidence });
      }
      if (description) void offerToApplyToSimilar([description], value);
    } catch (e) {
      setStatus(errorMessage(e));
      await refresh();
    }
  }

  async function offerToApplyToSimilar(merchants: string[], category: string) {
    try {
      const withTwins: string[] = [];
      let count = 0;
      for (const pattern of merchants) {
        const preview = await callTransaction<{ matching: number; would_change: number }>("preview_rule", {
          pattern,
          category,
          replacing: null,
        });
        if (preview.would_change > 0) {
          withTwins.push(pattern);
          count += preview.would_change;
        }
      }
      if (count > 0) {
        setSimilarToast({ text: similarOfferText(merchants, category, count), patterns: withTwins, category, count });
      }
    } catch {
      /* ignore */
    }
  }

  async function handleApplyToSimilar() {
    if (!similarToast) return;
    const { patterns, category } = similarToast;
    setSimilarToast(null);
    try {
      let changed = 0;
      for (const pattern of patterns) {
        changed += await callTransaction<number>("save_rule", { pattern, category, replacing: null, applyToExisting: true });
      }
      await refresh();
      setStatus(`Re-categorized ${changed} transaction${changed === 1 ? "" : "s"} as ${category}.`, "success");
    } catch (e) {
      setStatus(errorMessage(e));
    }
  }

  async function handleCreateManualTransaction(
    accountId: number,
    date: string,
    description: string,
    amount: string,
    category: string | null,
    memberId: number | null,
    notes: string | null,
    receiptPaths: string[] = [],
  ) {
    try {
      const newId = await callTransaction<number>("create_manual_transaction", { accountId, date, description, amount, category, memberId, notes });
      setLastUsedAccountId(accountId);
      // The transaction is saved by now, so a file that is refused is reported and the rest still go on.
      const notAttached: string[] = [];
      for (const path of receiptPaths) {
        try {
          await callTransaction("add_receipt", { transactionId: newId, path });
        } catch (e) {
          notAttached.push(`${fileName(path)} was not attached: ${errorMessage(e)}`);
        }
      }
      await refresh();
      setNewTransactionOpen(false);
      // With automatic linking on, an entry that completes a transfer is linked
      // straight away — say so, so it doesn't just quietly change shape.
      const autoLinked = await callTransaction<{ out_id: number; in_id: number }[]>("list_auto_linked_transfers").catch(() => []);
      const linkedNow = autoLinked.some((p) => p.out_id === newId || p.in_id === newId);
      if (notAttached.length > 0) {
        setStatus(`Added "${description}", but ${notAttached.join(" ")} Receipts can be added later from the transaction’s ⋯ menu.`);
        return;
      }
      setStatus(
        linkedNow ? `Added "${description}" and linked it as a transfer automatically — review it under “auto-linked”.` : `Added "${description}".`,
        "success",
      );
    } catch (e) {
      setStatus(errorMessage(e));
    }
  }

  async function handleRecategorize() {
    setBusy(true);
    setStatus("Categorizing…", "info");
    try {
      const ids = await callTransaction<number[]>("recategorize_uncategorized");
      await refresh();
      if (ids.length > 0) {
        setReviewIds(new Set(ids));
        setStatus(`Categorized ${ids.length} transaction${ids.length === 1 ? "" : "s"} — review below and fix any mistakes.`, "success");
      } else {
        setReviewIds(null);
        const sends = isPhone() && (await invoke<boolean>("phone_records_changes").catch(() => false));
        setStatus(sends ? "Your computer will categorize these when you sync." : "Nothing new to categorize.", "info");
      }
    } catch (e) {
      setStatus(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleBulkMemberChange(value: string) {
    const ids = Array.from(selectedIds);
    try {
      await callTransaction("bulk_set_transaction_member", { ids, memberId: value === "__none__" ? null : Number(value) });
      setSelectedIds(new Set());
      await refreshRows(ids);
    } catch (e) {
      setStatus(errorMessage(e));
    }
  }

  async function handleBulkSetExcludedFromBudget(excluded: boolean) {
    const ids = Array.from(selectedIds);
    const hadTransfer = ids.some((id) => {
      const t = transactions.find((row) => row.id === id);
      return t !== undefined && isTransferTransaction(t);
    });
    try {
      const changed = await callTransaction<number>("set_transactions_excluded_from_budget", { ids, excluded });
      setSelectedIds(new Set());
      await refreshRows(ids);
      if (hadTransfer && changed < ids.length) {
        setStatus("Transfers are already left out of your budget, so they were skipped.", "info");
      }
    } catch (e) {
      setStatus(errorMessage(e));
    }
  }

  async function handleBulkAddTag(tag: string) {
    const trimmed = tag.trim();
    if (!trimmed) return;
    const ids = Array.from(selectedIds);
    try {
      await Promise.all(ids.map((id) => callTransaction("add_tag", { transactionId: id, tag: trimmed })));
      setBulkTagText("");
      setSelectedIds(new Set());
      await refreshRows(ids);
    } catch (e) {
      setStatus(errorMessage(e));
    }
  }

  async function handleBulkCategoryChange(value: string) {
    if (value === "__new__") {
      const custom = await askNewCategory();
      if (!custom) return;
      value = custom;
    }
    const ids = Array.from(selectedIds);
    // Read before the reload: these are the merchants the change teaches rules for.
    const merchants = distinctMerchants(ids.map((id) => transactions.find((t) => t.id === id)?.description));
    try {
      await callTransaction("bulk_correct_category", { ids, category: value });
      setSelectedIds(new Set());
      await refreshRows(ids);
      if (merchants.length > 0) void offerToApplyToSimilar(merchants, value);
    } catch (e) {
      setStatus(errorMessage(e));
    }
  }

  async function handleBulkDelete() {
    setConfirmingBulkDelete(false);
    const ids = Array.from(selectedIds);
    try {
      const deletedIds = await callTransaction<number[]>("bulk_delete_transactions", { ids });
      setSelectedIds(new Set());
      await refresh();
      setUndoToast({ text: `Deleted ${deletedIds.length} transaction${deletedIds.length === 1 ? "" : "s"}.`, ids: deletedIds });
    } catch (e) {
      setStatus(errorMessage(e));
    }
  }

  async function handleUndoBulkDelete() {
    if (!undoToast) return;
    const ids = undoToast.ids;
    setUndoToast(null);
    try {
      await callTransaction("restore_transactions", { ids });
      await refresh();
      setStatus(`Restored ${ids.length} transaction${ids.length === 1 ? "" : "s"}.`, "success");
    } catch (e) {
      setStatus(errorMessage(e));
    }
  }

  async function handleBulkFlipSigns() {
    setConfirmingBulkFlip(false);
    const ids = Array.from(selectedIds);
    try {
      const result = await callTransaction<{ flipped: number; account_ids: number[] }>("flip_transaction_signs", { ids });
      setSelectedIds(new Set());
      await refresh();
      setStatus(`Flipped the sign of ${result.flipped} transaction${result.flipped === 1 ? "" : "s"}. Flip them again to undo.`, "success");
    } catch (e) {
      setStatus(errorMessage(e));
    }
  }

  async function handleAddSelectedToRecurring(cadence: string) {
    const ids = Array.from(selectedIds);
    try {
      const created = await callTransaction<number>("bulk_create_recurring_from_transactions", { ids, cadence });
      setSelectedIds(new Set());
      await refreshRecurring();
      setStatus(`Added ${created} transaction${created === 1 ? "" : "s"} to Recurring — adjust the cadence per item there if needed.`, "success");
    } catch (e) {
      setStatus(errorMessage(e));
    }
  }
  return {
    newTransactionOpen,
    reviewIds,
    confirmingBulkDelete,
    confirmingBulkFlip,
    undoToast,
    similarToast,
    categoryUndo,
    setCategoryUndo,
    handleUndoCategory,
    bulkTagText,
    setNewTransactionOpen,
    setReviewIds,
    setConfirmingBulkDelete,
    setConfirmingBulkFlip,
    setUndoToast,
    setSimilarToast,
    setBulkTagText,
    handleCategoryChange,
    handleApplyToSimilar,
    handleCreateManualTransaction,
    handleRecategorize,
    handleBulkMemberChange,
    handleBulkSetExcludedFromBudget,
    handleBulkAddTag,
    handleBulkCategoryChange,
    handleBulkDelete,
    handleUndoBulkDelete,
    handleBulkFlipSigns,
    handleAddSelectedToRecurring,
  };
}
