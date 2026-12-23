// @vitest-environment jsdom
// VS-158: below the ledger's narrow breakpoint the page controls collapse so the rows start sooner. These tests
// cover the pieces that change (page actions, filter bar, saved filters, the Review menu); every command must stay
// reachable, and the same elements must survive a width change so filters and focus are not lost.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createRef, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { TransactionsPageActions } from "./TransactionsPageActions";
import { TransactionFilterBar } from "./TransactionFilterBar";
import { TransactionSavedFilters } from "./TransactionSavedFilters";
import { TransactionsReviewMenu } from "./TransactionsReviewMenu";
import type { ImportReview } from "../imports/useImportReview";

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});
const render = (el: ReactElement) => act(() => root.render(el));
const button = (label: string) => [...container.querySelectorAll("button")].find((b) => b.textContent?.replace(/\s*▾$/, "").trim() === label);

describe("TransactionsPageActions when narrow", () => {
  const handleImport = vi.fn(async () => undefined);
  const openManageCategories = vi.fn();
  const onOpenFolder = vi.fn();
  const actions = (narrow: boolean, menuOpen: boolean) => (
    <TransactionsPageActions
      narrow={narrow}
      busy={false}
      importReview={{ pendingImport: null } as ImportReview}
      dataLoaded
      handleImport={handleImport}
      setNewTransactionOpen={vi.fn()}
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
      layoutWidgets={[]}
      onPinWidget={vi.fn()}
      folderActivity={{ pendingCount: 2, onOpen: onOpenFolder }}
      reviewMenu={<span data-review-slot>review</span>}
    />
  );

  it("keeps Add transaction visible and moves Import, Manage categories and Folder activity into a labelled More menu", () => {
    render(actions(true, false));
    expect([...container.querySelectorAll(".import-controls > button, .import-controls > .more-menu > button")].map((b) => b.textContent?.trim())).toEqual([
      "Add transaction",
      "More",
    ]);
    expect(container.querySelector("[data-review-slot]")).not.toBeNull();
    const more = button("More")!;
    expect(more.getAttribute("aria-label")).toBe("More actions");

    render(actions(true, true));
    const items = [...container.querySelectorAll(".more-menu-item")].map((b) => b.textContent?.trim());
    expect(items).toEqual([
      "Import transactions",
      "Manage categories",
      "Folder activity (2)",
      "Manage family members",
      "Categorize uncategorized",
      "Export CSV",
      "Account move history",
    ]);
    act(() => [...container.querySelectorAll<HTMLButtonElement>(".more-menu-item")][0].click());
    expect(handleImport).toHaveBeenCalledTimes(1);
  });

  it("leaves the wide layout as it was, with no Review slot", () => {
    render(actions(false, false));
    expect([...container.querySelectorAll(".import-controls > button")].map((b) => b.textContent?.trim())).toEqual([
      "Import transactions",
      "Folder activity (2)",
      "Add transaction",
      "Manage categories",
    ]);
    expect(container.querySelector("[data-review-slot]")).toBeNull();
    expect(button("⋯")).toBeDefined();
  });
});

describe("TransactionsReviewMenu", () => {
  it("lists every queue with its count and puts no summed total on the button, since queues overlap", () => {
    const onInbox = vi.fn();
    const onTransfers = vi.fn();
    render(
      <TransactionsReviewMenu
        items={[
          { id: "inbox", label: "Review transactions", count: 4, onSelect: onInbox, attrs: { "data-inbox-open": "" } },
          { id: "transfers", label: "Possible transfers", count: 2, onSelect: onTransfers },
          { id: "none", label: "Auto-linked", count: 0, onSelect: vi.fn() },
        ]}
      />,
    );
    const trigger = button("Review")!;
    expect(trigger.textContent).not.toMatch(/[0-9]/);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    act(() => trigger.click());
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const items = [...container.querySelectorAll<HTMLButtonElement>(".review-menu-item")];
    expect(items.map((b) => b.textContent?.trim())).toEqual(["Review transactions (4)", "Possible transfers (2)"]);
    expect(items[0].hasAttribute("data-inbox-open")).toBe(true);
    act(() => items[1].click());
    expect(onTransfers).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".review-menu-item")).toBeNull();
  });

  it("keeps an active queue reachable so it can be switched off, and says Review when nothing is waiting", () => {
    const toggle = vi.fn();
    render(<TransactionsReviewMenu items={[{ id: "cat", label: "Needs a category", activeLabel: "Show all transactions", count: 0, active: true, onSelect: toggle }]} />);
    act(() => button("Review")!.click());
    const item = container.querySelector<HTMLButtonElement>(".review-menu-item")!;
    expect(item.textContent?.trim()).toBe("Show all transactions");
    expect(item.getAttribute("aria-pressed")).toBe("true");
    act(() => item.click());
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it("renders nothing when there is no queue", () => {
    render(<TransactionsReviewMenu items={[{ id: "a", label: "A", count: 0, onSelect: vi.fn() }]} />);
    expect(container.innerHTML).toBe("");
  });
});

describe("TransactionFilterBar when narrow", () => {
  const bar = (narrow: boolean, over: Partial<Parameters<typeof TransactionFilterBar>[0]> = {}) => (
    <TransactionFilterBar
      narrow={narrow}
      searchText=""
      setSearchText={vi.fn()}
      categoryFilterOptions={[{ value: "all", label: "All categories" }]}
      filterCategory="all"
      setFilterCategory={vi.fn()}
      accounts={[]}
      filterAccountIds="all"
      setFilterAccountIds={vi.fn()}
      familyMembers={[]}
      filterMemberIds="all"
      setFilterMemberIds={vi.fn()}
      filterFrom=""
      setFilterFrom={vi.fn()}
      filterTo=""
      setFilterTo={vi.fn()}
      filterTag="all"
      allTags={[]}
      setFilterTag={vi.fn()}
      {...over}
    />
  );
  const group = () => container.querySelector<HTMLElement>(".ledger-filters-group")!;

  it("keeps Search in view and folds the other filters behind one Filters button", () => {
    render(bar(true));
    expect(container.querySelector<HTMLInputElement>("input[type=search]")).not.toBeNull();
    const toggle = button("Filters")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(group().hidden).toBe(true);
    act(() => toggle.click());
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(group().hidden).toBe(false);
  });

  it("counts the filters that are applied, so a collapsed group still shows active choices", () => {
    render(bar(true, { filterCategory: "Groceries", filterAccountIds: new Set([1]), filterTag: "trip" }));
    expect(button("Filters (3 applied)")).toBeDefined();
  });

  it("is the same set of controls in the wide layout, with no Filters button", () => {
    render(bar(false));
    expect(button("Filters")).toBeUndefined();
    expect(group().hidden).toBe(false);
  });

  it("keeps the same elements, and so the typed search and its focus, when the width changes", () => {
    render(bar(false));
    const input = container.querySelector<HTMLInputElement>("input[type=search]")!;
    const filterGroup = group();
    input.focus();
    render(bar(true));
    expect(container.querySelector("input[type=search]")).toBe(input);
    expect(group()).toBe(filterGroup);
    expect(document.activeElement).toBe(input);
    render(bar(false));
    expect(container.querySelector("input[type=search]")).toBe(input);
  });

  it("keeps the folded filters open while focus is inside them when the window narrows", () => {
    render(bar(false));
    const inside = group().querySelector<HTMLElement>("button")!;
    act(() => inside.focus());
    render(bar(true));
    expect(group().hidden).toBe(false);
    expect(button("Filters")!.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(inside);
    act(() => inside.blur());
    expect(group().hidden).toBe(true);
    expect(button("Filters")!.getAttribute("aria-expanded")).toBe("false");
    act(() => button("Filters")!.click());
    act(() => button("Filters")!.click());
    expect(group().hidden).toBe(true);
  });
});

describe("TransactionSavedFilters when narrow", () => {
  it("keeps the saved filters open while focus is inside them when the window narrows", () => {
    const props = { savedFilters: [{ name: "Rent", filter: {} }], applySavedFilter: vi.fn(), deleteSavedFilter: vi.fn(), savingFilter: false, saveCurrentFilter: vi.fn(), newFilterName: "", setNewFilterName: vi.fn(), setSavingFilter: vi.fn(), transferCandidatePairs: [], setTransferReviewOpen: vi.fn(), autoLinkedPairs: [], setAutoLinkReviewOpen: vi.fn() } as unknown as Omit<Parameters<typeof TransactionSavedFilters>[0], "narrow">;
    render(<TransactionSavedFilters narrow={false} {...props} />);
    const inside = container.querySelector<HTMLElement>("#saved-filter-items button")!;
    act(() => inside.focus());
    render(<TransactionSavedFilters narrow {...props} />);
    expect(container.querySelector<HTMLElement>("#saved-filter-items")!.hidden).toBe(false);
    expect(document.activeElement).toBe(inside);
    act(() => inside.blur());
    expect(container.querySelector<HTMLElement>("#saved-filter-items")!.hidden).toBe(true);
    expect(button("Saved filters (1)")!.getAttribute("aria-expanded")).toBe("false");
  });

  const saved = { name: "Rent", filter: {} } as never;
  const strip = (narrow: boolean) => (
    <TransactionSavedFilters
      narrow={narrow}
      savedFilters={[saved]}
      applySavedFilter={vi.fn()}
      deleteSavedFilter={vi.fn()}
      savingFilter={false}
      saveCurrentFilter={vi.fn()}
      newFilterName=""
      setNewFilterName={vi.fn()}
      setSavingFilter={vi.fn()}
      transferCandidatePairs={[{} as never]}
      setTransferReviewOpen={vi.fn()}
      autoLinkedPairs={[{} as never]}
      setAutoLinkReviewOpen={vi.fn()}
    />
  );

  it("folds saved filters under one button and leaves the review queues to the Review menu", () => {
    render(strip(true));
    expect(container.textContent).not.toContain("possible transfer");
    expect(container.textContent).not.toContain("auto-linked");
    const toggle = button("Saved filters (1)")!;
    const items = container.querySelector<HTMLElement>(".saved-filter-items")!;
    expect(items.hidden).toBe(true);
    act(() => toggle.click());
    expect(items.hidden).toBe(false);
    expect(items.textContent).toContain("Rent");
  });

  it("keeps the wide layout: chips and both review buttons in the strip", () => {
    render(strip(false));
    expect(button("Saved filters (1)")).toBeUndefined();
    expect(container.textContent).toContain("1 possible transfer — review");
    expect(container.textContent).toContain("1 auto-linked — review");
    expect(container.querySelector<HTMLElement>(".saved-filter-items")!.hidden).toBe(false);
  });
});
