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
    handleExportTransactionsCsv={later} openAccountMoveHistory={nothing} />
);
const checking: Account = { id: 7, name: "Everyday Checking", account_type: "checking", starting_balance: "100", current_balance: "123.45", institution: null, mask: null, interest_rate: null, excluded_from_debt_payoff: false, member_id: null, member_name: null, checkpoint_date: null, icon_key: null, import_flip_signs: null, hidden: false };
const account = <AccountDetailView account={checking} onBack={nothing} onOpenTransactions={nothing} onOpenPayment={nothing} onMessage={nothing} />;
const investments = (
  <InvestmentsView holdings={[]} accounts={[{ ...checking, id: 1, name: "Retirement", account_type: "investment" }]} onCreate={nothing} onImportSaved={later}
    onUpdatePrice={nothing} onDelete={nothing} livePricesEnabled={false} onFetchQuote={async () => null} layoutWidgets={[]} onPinWidget={nothing}
    portfolioHistory={[]} allocationTargets={[]} onSetAllocationTargets={nothing} onSaveProjectionAsGoal={later} onOpenAccountDetail={nothing} />
);
const protection = (isProtected: boolean) => (
  <ProfileProtectionSection profiles={[{ id: "p", name: "Practice", is_active: true, is_password_protected: isProtected } as Profile]} onProtected={nothing} />
);

describe("a phone showing the computer's copy", () => {
  test("the data page offers no export, backups or setup import", async () => {
    await render(data);
    expect(container.textContent).not.toMatch(/Export a copy|Back up now|Restore|Setup data|Import setup data/);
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

  test("importing transactions, holdings and statements is not offered", async () => {
    await render(transactions);
    expect(container.textContent).not.toContain("Import transactions");
    expect(container.textContent).toContain("Categorize uncategorized");
    await render(account);
    expect(container.textContent).not.toMatch(/Upload a statement|CSV or OFX download/);
    expect(container.querySelector("[data-statement-balance]")).not.toBeNull();
    await render(investments);
    expect(container.textContent).not.toContain("Import holdings");
  });

  test("search and quick settings leave out the cards that are not there", () => {
    const ids = visibleSettings(true, true).map((entry) => entry.id);
    for (const id of ["data-file", "backups", "backup-history", "setup-data", "live-prices", "statement-layouts", "protection-leftovers"]) {
      expect(ids).not.toContain(id);
    }
    for (const id of ["password-protection", "automatic-locking", "mobile-snapshots", "categorization-rules"]) expect(ids).toContain(id);
    expect(searchSettings("backup", true)).toEqual([]);
  });
});

test("the phone's own profile keeps all of them", async () => {
  copy.sends = false;
  await render(data);
  expect(container.textContent).toContain("Export a copy");
  expect(container.textContent).toContain("Back up now");
  expect(container.textContent).toContain("Setup data");
  await render(transactions);
  expect(container.textContent).toContain("Import transactions");
  await render(investments);
  expect(container.textContent).toContain("Import holdings");
});
