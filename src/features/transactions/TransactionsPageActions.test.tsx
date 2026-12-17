// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { TransactionsPageActions } from "./TransactionsPageActions";
import type { ImportReview } from "../imports/useImportReview";
import type { WidgetId } from "../../shared/lib/dashboardLayout";

describe("TransactionsPageActions", () => {
  let container: HTMLDivElement;
  let root: Root;
  const handleImport = vi.fn(async () => undefined);
  const setNewTransactionOpen = vi.fn();
  const openManageCategories = vi.fn();

  beforeEach(() => {
    handleImport.mockClear();
    setNewTransactionOpen.mockClear();
    openManageCategories.mockClear();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => {
      root.render(
        <TransactionsPageActions
          busy={false}
          importReview={{ pendingImport: null } as ImportReview}
          dataLoaded
          handleImport={handleImport}
          setNewTransactionOpen={setNewTransactionOpen}
          moreMenuRef={createRef<HTMLDivElement>()}
          setMoreMenuOpen={vi.fn()}
          moreMenuOpen={false}
          moreMenuShouldRender={false}
          moreMenuClosing={false}
          openManageCategories={openManageCategories}
          openManageFamilyMembers={vi.fn()}
          handleRecategorize={vi.fn(async () => undefined)}
          handleExportTransactionsCsv={vi.fn(async () => undefined)}
          openAccountMoveHistory={vi.fn()}
          layoutWidgets={[]}
          onPinWidget={vi.fn()}
        />,
      );
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);

  it("has no standing account menu: Import and Add transaction each ask for the account themselves", () => {
    expect(container.querySelector("#ledger-account-select")).toBeNull();
    expect(container.querySelector(".import-controls-label")).toBeNull();
    expect(container.textContent).not.toContain("Add to");
  });

  it("keeps the Import and Add transaction buttons working", () => {
    act(() => button("Import transactions")!.click());
    expect(handleImport).toHaveBeenCalledTimes(1);
    act(() => button("Add transaction")!.click());
    expect(setNewTransactionOpen).toHaveBeenCalledWith(true);
  });

  it("offers Account move history in the More actions menu, not as a button above the table", () => {
    const setMoreMenuOpen = vi.fn();
    const openAccountMoveHistory = vi.fn();
    act(() => {
      root.render(
        <TransactionsPageActions
          busy={false}
          importReview={{ pendingImport: null } as ImportReview}
          dataLoaded
          handleImport={handleImport}
          setNewTransactionOpen={setNewTransactionOpen}
          moreMenuRef={createRef<HTMLDivElement>()}
          setMoreMenuOpen={setMoreMenuOpen}
          moreMenuOpen
          moreMenuShouldRender
          moreMenuClosing={false}
          openManageCategories={openManageCategories}
          openManageFamilyMembers={vi.fn()}
          handleRecategorize={vi.fn(async () => undefined)}
          handleExportTransactionsCsv={vi.fn(async () => undefined)}
          openAccountMoveHistory={openAccountMoveHistory}
          layoutWidgets={[]}
          onPinWidget={vi.fn()}
        />,
      );
    });
    const items = [...container.querySelectorAll(".more-menu-item")].map((b) => b.textContent?.trim());
    expect(items).toEqual(["Manage family members", "Categorize uncategorized", "Export CSV", "Account move history"]);
    act(() => container.querySelector<HTMLButtonElement>(".more-menu-item[data-account-move-history]")!.click());
    expect(setMoreMenuOpen).toHaveBeenCalledWith(false);
    expect(openAccountMoveHistory).toHaveBeenCalledTimes(1);
  });

  it("has Manage categories as a quick button beside Import and Add transaction", () => {
    const labels = [...container.querySelectorAll(".import-controls > button")].map((b) => b.textContent?.trim());
    expect(labels).toEqual(["Import transactions", "Add transaction", "Manage categories"]);
    act(() => button("Manage categories")!.click());
    expect(openManageCategories).toHaveBeenCalledTimes(1);
  });

  it("no longer repeats Manage categories in the ⋯ menu", () => {
    act(() => {
      root.render(
        <TransactionsPageActions
          busy={false}
          importReview={{ pendingImport: null } as ImportReview}
          dataLoaded
          handleImport={handleImport}
          setNewTransactionOpen={setNewTransactionOpen}
          moreMenuRef={createRef<HTMLDivElement>()}
          setMoreMenuOpen={vi.fn()}
          moreMenuOpen
          moreMenuShouldRender
          moreMenuClosing={false}
          openManageCategories={openManageCategories}
          openManageFamilyMembers={vi.fn()}
          handleRecategorize={vi.fn(async () => undefined)}
          handleExportTransactionsCsv={vi.fn(async () => undefined)}
          openAccountMoveHistory={vi.fn()}
          layoutWidgets={[]}
          onPinWidget={vi.fn()}
        />,
      );
    });
    expect([...container.querySelectorAll(".more-menu-item")].map((b) => b.textContent?.trim())).toEqual([
      "Manage family members",
      "Categorize uncategorized",
      "Export CSV",
      "Account move history",
    ]);
  });

  const show = (layoutWidgets: WidgetId[], onPinWidget = vi.fn(), narrow = false, menuOpen = true) => act(() => {
    root.render(
      <TransactionsPageActions
        narrow={narrow}
        busy={false}
        importReview={{ pendingImport: null } as ImportReview}
        dataLoaded
        handleImport={handleImport}
        setNewTransactionOpen={setNewTransactionOpen}
        moreMenuRef={createRef<HTMLDivElement>()}
        setMoreMenuOpen={vi.fn()}
        moreMenuOpen={menuOpen}
        moreMenuShouldRender={menuOpen}
        moreMenuClosing={false}
        openManageCategories={openManageCategories}
        openManageFamilyMembers={vi.fn()}
        handleRecategorize={vi.fn(async () => undefined)}
        handleExportTransactionsCsv={vi.fn(async () => undefined)}
        openAccountMoveHistory={vi.fn()}
        layoutWidgets={layoutWidgets}
        onPinWidget={onPinWidget}
      />,
    );
  });

  it.each([["wide", false], ["narrow", true]])("pins the Recent transactions card from the foot of the More menu (%s)", (_, narrow) => {
    const onPinWidget = vi.fn();
    show([], onPinWidget, narrow as boolean, true);
    const row = container.querySelector('[data-pin-row="recent_transactions"]')!;
    expect(row.classList.contains("no-print")).toBe(true);
    expect(row.textContent).toContain("Recent transactions card");
    expect(row.closest(".more-menu-panel")).not.toBeNull();
    expect(container.querySelectorAll(".import-controls > [data-pin-row]")).toHaveLength(0);
    act(() => button("Pin to Dashboard")!.click());
    expect(onPinWidget).toHaveBeenCalledWith("recent_transactions");
  });

  it("says Pinned once the card is on the Dashboard", () => {
    show(["recent_transactions"]);
    expect(container.querySelector('[data-pin-row="recent_transactions"]')!.textContent).toContain("Pinned \u2713");
    expect(button("Pin to Dashboard")).toBeUndefined();
  });
});
