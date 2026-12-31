import { describe, expect, it } from "vitest";
import { transactionRowActions } from "./transactionRowActions";
const t = (over: Partial<{ amount: string; split_count: number; notes: string | null; excluded_from_budget: boolean }> = {}) =>
  ({ amount: "-20.00", split_count: 0, notes: null, excluded_from_budget: false, ...over }) as never;
const base = { splitEnabled: true, debtEnabled: true, isLoanAccount: false, canApplyToDebt: true, hasPrincipalOverride: false, hasAppliedDebt: false, budgetExclusionEnabled: false, isTransfer: false };

describe("transactionRowActions", () => {
  it("offers split, apply to a debt, note, tag and delete for an ordinary purchase", () => {
    expect(transactionRowActions(t(), base).map((a) => a.label)).toEqual(["Split", "Apply to a debt", "Add note", "Add tag", "Delete"]);
  });
  it("says Edit splits / Edit note when they exist", () => {
    expect(transactionRowActions(t({ split_count: 2, notes: "x" }), base).map((a) => a.label)).toEqual(["Edit splits", "Apply to a debt", "Edit note", "Add tag", "Delete"]);
  });
  it("offers principal on a loan account instead of apply to a debt", () => {
    expect(transactionRowActions(t(), { ...base, isLoanAccount: true }).map((a) => a.id)).toEqual(["split", "principal", "note", "tag", "delete"]);
  });
  it("hides debt items when the feature is off, already applied, or money came in", () => {
    expect(transactionRowActions(t(), { ...base, debtEnabled: false }).some((a) => a.id === "applyDebt")).toBe(false);
    expect(transactionRowActions(t(), { ...base, hasAppliedDebt: true }).some((a) => a.id === "applyDebt")).toBe(false);
    expect(transactionRowActions(t({ amount: "20.00" }), base).some((a) => a.id === "applyDebt")).toBe(false);
  });
  it("hides split when splitting is turned off", () => {
    expect(transactionRowActions(t(), { ...base, splitEnabled: false }).some((a) => a.id === "split")).toBe(false);
  });
  it("hides principal on a loan account when it is already set or debt is off", () => {
    expect(transactionRowActions(t(), { ...base, isLoanAccount: true, hasPrincipalOverride: true }).some((a) => a.id === "principal")).toBe(false);
    expect(transactionRowActions(t(), { ...base, isLoanAccount: true, debtEnabled: false }).some((a) => a.id === "principal")).toBe(false);
  });
  it("hides apply to a debt when no debt can take it", () => {
    expect(transactionRowActions(t(), { ...base, canApplyToDebt: false }).some((a) => a.id === "applyDebt")).toBe(false);
  });
  it("offers Exclude from budget just before Delete when the switch is on", () => {
    const items = transactionRowActions(t(), { ...base, budgetExclusionEnabled: true });
    expect(items.map((a) => a.id)).toEqual(["split", "applyDebt", "note", "tag", "budget", "delete"]);
    expect(items.find((a) => a.id === "budget")?.label).toBe("Exclude from budget");
  });
  it("says Include in budget on a row that is already marked", () => {
    const items = transactionRowActions(t({ excluded_from_budget: true }), { ...base, budgetExclusionEnabled: true });
    expect(items.find((a) => a.id === "budget")?.label).toBe("Include in budget");
  });
  it("offers no budget item with the switch off, or on a transfer", () => {
    expect(transactionRowActions(t(), base).some((a) => a.id === "budget")).toBe(false);
    expect(transactionRowActions(t(), { ...base, budgetExclusionEnabled: true, isTransfer: true }).some((a) => a.id === "budget")).toBe(false);
  });
});

describe("a phone", () => {
  it("offers Edit first, since tappable text is easy to miss there", () => {
    expect(transactionRowActions(t(), { ...base, phone: true })[0]).toEqual({ id: "edit", label: "Edit" });
    expect(transactionRowActions(t(), base).some((a) => a.id === "edit")).toBe(false);
  });
});

describe("receipts", () => {
  it("sits after the tag item when receipts are on", () => {
    expect(transactionRowActions(t(), { ...base, receiptsEnabled: true }).map((a) => a.label)).toEqual(["Split", "Apply to a debt", "Add note", "Add tag", "Receipts", "Delete"]);
  });
  it("is not offered when receipts are off (a phone)", () => {
    expect(transactionRowActions(t(), base).some((a) => a.id === "receipts")).toBe(false);
  });
});
