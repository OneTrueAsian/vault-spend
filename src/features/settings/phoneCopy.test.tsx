// @vitest-environment jsdom
// On a phone showing the computer's copy, controls that would only be refused there are left out.
import { act, createRef, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { DataSection } from "./DataSection";
import { ProfileProtectionSection } from "../profiles/ProfileProtectionSection";
import { TransactionsPageActions } from "../transactions/TransactionsPageActions";
import { AccountDetailView } from "../transactions/AccountDetailView";
import { InvestmentsView } from "../investments/InvestmentsView";
import { HoldingImportDialog } from "../investments/HoldingImportDialog";
import { searchSettings, visibleSettings } from "../../shared/lib/settingsIndex";
import type { ImportReview } from "../imports/useImportReview";
import type { Account, Profile } from "../../shared/lib/types";

const { invoke, copy } = vi.hoisted(() => {
  const copy = { sends: true };
  return {
    copy,
    invoke: vi.fn(async (command: string) => (command === "phone_records_changes" ? copy.sends : command === "get_inflation_pct" ? "3" : [])),
  };
});
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
const picker = vi.hoisted(() => ({ open: vi.fn(), save: vi.fn() }));
vi.mock("../../shared/native/nativeDialog", () => picker);
vi.mock("@tauri-apps/api/webview", () => ({ getCurrentWebview: () => ({ onDragDropEvent: async () => () => undefined }) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => undefined }));
vi.mock("../investments/AccumulationSection", () => ({ AccountAccumulationSection: () => null, AccumulationSummaryCard: () => null }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root, container: HTMLDivElement;
beforeEach(() => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X)");
  Element.prototype.scrollIntoView = () => undefined;
  copy.sends = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});
const render = (element: ReactElement) => act(async () => root.render(element));
const nothing = () => undefined;
const later = async () => undefined;
const buttons = () => [...container.querySelectorAll("button")].map((b) => b.textContent?.trim());

const data = (
  <DataSection dataFileLocation="/var/mobile/x.db" onRelocateDataFile={nothing} onExportDatabase={nothing} onUseExistingDataFile={nothing}
    backups={[]} onCreateBackupNow={nothing} onRestoreBackup={nothing} copyDir={null} onSetCopyDir={nothing} onBrowseCopyDir={nothing}
    onDownloadSetupTemplate={nothing} onImportSetupData={nothing} isProtected={false} />
);
const transactions = (
  <TransactionsPageActions busy={false} importReview={{ pendingImport: null } as ImportReview} dataLoaded handleImport={later}
    setNewTransactionOpen={nothing} moreMenuRef={createRef<HTMLDivElement>()} setMoreMenuOpen={nothing} moreMenuOpen moreMenuShouldRender
    moreMenuClosing={false} openManageCategories={nothing} openManageFamilyMembers={nothing} handleRecategorize={later}
    handleExportTransactionsCsv={later} openAccountMoveHistory={nothing} layoutWidgets={[]} onPinWidget={nothing} />
);
const checking: Account = { id: 7, name: "Everyday Checking", account_type: "checking", starting_balance: "100", current_balance: "123.45", institution: null, mask: null, interest_rate: null, excluded_from_debt_payoff: false, member_id: null, member_name: null, checkpoint_date: null, icon_key: null, import_flip_signs: null, hidden: false };
const account = <AccountDetailView account={checking} onBack={nothing} onOpenTransactions={nothing} onOpenPayment={nothing} onMessage={nothing} />;
const investments = (
  <InvestmentsView holdings={[]} accounts={[{ ...checking, id: 1, name: "Retirement", account_type: "investment" }]} onCreate={nothing} onImportSaved={later}
    onUpdatePrice={nothing} onDelete={nothing} livePricesEnabled={false} onFetchQuote={async () => null} layoutWidgets={[]} onPinWidget={nothing}
    portfolioHistory={[]} allocationTargets={[]} onSetAllocationTargets={nothing} goalProjection={{ startingBalance: null, monthlyContribution: "0", annualReturnPct: "7", years: 20 }} onSetGoalProjection={nothing} onSaveProjectionAsGoal={later} onOpenAccountDetail={nothing} />
);
const protection = (isProtected: boolean) => (
  <ProfileProtectionSection profiles={[{ id: "p", name: "Practice", is_active: true, is_password_protected: isProtected } as Profile]} onProtected={nothing} />
);

describe("a phone showing the computer's copy", () => {
  test("the data page offers no setup import, export or backups", async () => {
    await render(data);
    expect(container.textContent).not.toMatch(/Import setup data|Export a copy|Back up now|Restore|Download setup template/);
  });

  test("password actions are left out, and automatic locking stays", async () => {
    await render(protection(true));
    expect(container.textContent).toContain("Password protection: On");
    expect(container.textContent).toContain("Lock after inactivity");
    expect(buttons()).not.toEqual(expect.arrayContaining(["Change password"]));
    expect(container.textContent).not.toMatch(/Change password|Regenerate recovery key|Remove protection/);
    await render(protection(false));
    expect(container.textContent).not.toContain("Turn on password protection");
  });

  test("transactions and holdings can be brought in", async () => {
    await render(transactions);
    expect(container.textContent).toContain("Import transactions");
    expect(container.textContent).toContain("Categorize uncategorized");
    await render(investments);
    expect(container.textContent).toContain("Import holdings");
  });

  test("a holdings file is chosen with the iPhone's own file picker", async () => {
    picker.open.mockResolvedValue("/private/var/mobile/Inbox/holdings.csv");
    await render(<HoldingImportDialog accounts={[{ ...checking, id: 1, name: "Retirement", account_type: "investment" }]} onClose={nothing} onSaved={later} />);
    const choose = [...document.querySelectorAll("button")].find((b) => b.textContent === "Choose a CSV file");
    await act(async () => choose!.click());
    expect(picker.open).toHaveBeenCalled();
    expect(document.body.textContent).toContain("holdings.csv");
    expect(document.body.textContent).not.toMatch(/Browse files|full path/);
  });

  test("search and quick settings leave out the cards that are not there", () => {
    const ids = visibleSettings(true, true).map((entry) => entry.id);
    for (const id of ["data-file", "backups", "backup-history", "live-prices", "statement-layouts", "protection-leftovers", "setup-data"]) {
      expect(ids).not.toContain(id);
    }
    for (const id of ["password-protection", "automatic-locking", "mobile-snapshots", "categorization-rules"]) expect(ids).toContain(id);
    expect(searchSettings("backup", true)).toEqual([]);
  });
});

describe("statement reconciliation belongs to the computer", () => {
  const nothingToReconcile = async () => {
    await render(account);
    expect(container.querySelector("[data-reconcile-card]")).toBeNull();
    expect(container.querySelector("[data-last-reconciled]")).toBeNull();
    expect(container.textContent).not.toMatch(/[Rr]econcil|Upload a statement|CSV or OFX download/);
  };

  test("an account page on a phone has none of it, on the computer's copy or the phone's own", async () => {
    await nothingToReconcile();
    copy.sends = false;
    await render(<span />);
    await nothingToReconcile();
  });

  test("a phone's settings leave out the saved statement layouts", () => {
    expect(visibleSettings(true, false).map((entry) => entry.id)).not.toContain("statement-layouts");
    expect(visibleSettings(false).map((entry) => entry.id)).toContain("statement-layouts");
  });

  test("the computer keeps it", async () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0)");
    await render(account);
    expect(container.querySelector("[data-reconcile-card]")).not.toBeNull();
    expect(container.textContent).toContain("Last reconciled");
  });
});

test("the phone's own profile keeps all of them", async () => {
  copy.sends = false;
  await render(data);
  expect(container.textContent).toContain("Export a copy");
  expect(container.textContent).toContain("Back up now");
  expect(container.textContent).not.toContain("Setup data");
  await render(transactions);
  expect(container.textContent).toContain("Import transactions");
  await render(investments);
  expect(container.textContent).toContain("Import holdings");
});
