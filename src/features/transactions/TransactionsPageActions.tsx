import type * as React from "react";
import type { ReactNode } from "react";
import type { ImportReview } from "../imports/useImportReview";
import { isPhone } from "../../shared/lib/isPhone";
import type { WidgetId } from "../../shared/lib/dashboardLayout";
import { PinToDashboardButton } from "../../shared/ui/PinToDashboardButton";

interface TransactionsPageActionsProps {
  /** Narrow window (VS-158): only Add transaction stays beside the title; Import, Folder activity and Manage categories move into the More menu (Folder activity is also in the Review menu while files are waiting). */
  narrow?: boolean;
  /** Narrow window: the Review menu, shown right after Add transaction. */
  reviewMenu?: ReactNode;
  busy: boolean;
  importReview: ImportReview;
  dataLoaded: boolean;
  handleImport: () => Promise<void>;
  setNewTransactionOpen: React.Dispatch<React.SetStateAction<boolean>>;
  moreMenuRef: React.RefObject<HTMLDivElement | null>;
  setMoreMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  moreMenuOpen: boolean;
  moreMenuShouldRender: boolean;
  moreMenuClosing: boolean;
  openManageCategories: () => void;
  openManageFamilyMembers: () => void;
  handleRecategorize: () => Promise<void>;
  handleExportTransactionsCsv: () => Promise<void>;
  /** Opens the read-only history of moves between accounts (from the More actions menu). */
  openAccountMoveHistory: () => void;
  /** Folder activity (VS-102), shown once folder imports are set up: opens the activity dialog. */
  folderActivity?: { pendingCount: number; onOpen: () => void } | null;
  layoutWidgets: WidgetId[];
  onPinWidget: (id: WidgetId) => void;
}

/** The menu opens leftwards from its button. On a phone the button can wrap to the left edge, where that
 * would put the menu off the screen, so it opens rightwards there. */
export function keepOnScreen(panel: HTMLDivElement | null) {
  const button = panel?.parentElement;
  if (!panel || !button || !isPhone() || button.getBoundingClientRect().right - panel.offsetWidth >= 8) return;
  Object.assign(panel.style, { left: "0", right: "auto", transformOrigin: "top left" });
}

/** The Transactions page's own buttons, beside its title: Import, Folder activity (once folder imports are set up), Add, Manage categories, and the ⋯ menu. Import and Add each ask
 * which account they are for, so nothing here stands for an account. */
export function TransactionsPageActions({
  narrow = false,
  reviewMenu = null,
  busy,
  importReview,
  dataLoaded,
  handleImport,
  setNewTransactionOpen,
  moreMenuRef,
  setMoreMenuOpen,
  moreMenuOpen,
  moreMenuShouldRender,
  moreMenuClosing,
  openManageCategories,
  openManageFamilyMembers,
  handleRecategorize,
  handleExportTransactionsCsv,
  openAccountMoveHistory,
  folderActivity = null,
  layoutWidgets,
  onPinWidget,
}: TransactionsPageActionsProps) {
  const unavailable = busy || importReview.pendingImport !== null || !dataLoaded;
  // At the foot of the More menu at every width, so it never crowds the page's own buttons. It is padded like the menu items above it.
  const pin = (
    <span className="no-print" data-pin-row="recent_transactions" style={{ display: "block", padding: "8px 10px" }}>
      <span className="account-col" style={{ marginRight: 10 }}>Recent transactions card</span>
      <PinToDashboardButton widgetId="recent_transactions" layoutWidgets={layoutWidgets} onPin={onPinWidget} />
    </span>
  );
  return (
    <div className="import-controls">
      {!narrow && (
        <button onClick={handleImport} disabled={unavailable}>
          {busy ? "Importing…" : "Import transactions"}
        </button>
      )}
      {!narrow && folderActivity && (
        <button
          type="button"
          className="modal-secondary"
          onClick={folderActivity.onOpen}
          disabled={busy || importReview.pendingImport !== null || !dataLoaded}
          data-folder-activity-open
        >
          {folderActivity.pendingCount > 0 ? `Folder activity (${folderActivity.pendingCount})` : "Folder activity"}
        </button>
      )}
      <button
        className="modal-secondary"
        onClick={() => setNewTransactionOpen(true)}
        disabled={busy || importReview.pendingImport !== null || !dataLoaded}
      >
        Add transaction
      </button>
      {narrow && reviewMenu}
      {!narrow && (
        <button className="modal-secondary" onClick={openManageCategories} disabled={unavailable}>
          Manage categories
        </button>
      )}
      <div className="more-menu" ref={moreMenuRef}>
        <button
          type="button"
          className="modal-secondary btn-icon"
          onClick={() => setMoreMenuOpen((v) => !v)}
          disabled={busy || importReview.pendingImport !== null || !dataLoaded}
          aria-label="More actions"
          title="More actions"
          aria-haspopup="true"
          aria-expanded={moreMenuOpen}
        >
          {narrow ? "More" : "⋯"}
        </button>
        {moreMenuShouldRender && (
          <div ref={keepOnScreen} className={moreMenuClosing ? "more-menu-panel more-menu-panel-closing" : "more-menu-panel"}>
            {narrow && (
              <>
                <button
                  type="button"
                  className="more-menu-item"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    void handleImport();
                  }}
                >
                  Import transactions
                </button>
                <button
                  type="button"
                  className="more-menu-item"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    openManageCategories();
                  }}
                >
                  Manage categories
                </button>
                {folderActivity && (
                  <button
                    type="button"
                    className="more-menu-item"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      folderActivity.onOpen();
                    }}
                    data-folder-activity-open
                  >
                    {folderActivity.pendingCount > 0 ? `Folder activity (${folderActivity.pendingCount})` : "Folder activity"}
                  </button>
                )}
                <div className="more-menu-divider"></div>
              </>
            )}
            <button
              type="button"
              className="more-menu-item"
              onClick={() => {
                setMoreMenuOpen(false);
                openManageFamilyMembers();
              }}
            >
              Manage family members
            </button>
            <div className="more-menu-divider"></div>
            <button
              type="button"
              className="more-menu-item"
              onClick={() => {
                setMoreMenuOpen(false);
                handleRecategorize();
              }}
              title="Re-run categorization on every Uncategorized transaction using what's been learned so far"
            >
              Categorize uncategorized
            </button>
            {!isPhone() && <>
              <div className="more-menu-divider"></div>
              <button
                type="button"
                className="more-menu-item"
                onClick={() => {
                  setMoreMenuOpen(false);
                  handleExportTransactionsCsv();
                }}
              >
                Export CSV
              </button>
            </>}
            <div className="more-menu-divider"></div>
            <button
              type="button"
              className="more-menu-item"
              onClick={() => {
                setMoreMenuOpen(false);
                openAccountMoveHistory();
              }}
              data-account-move-history
            >
              Account move history
            </button>
            <div className="more-menu-divider"></div>
            {pin}
          </div>
        )}
      </div>
    </div>
  );
}
