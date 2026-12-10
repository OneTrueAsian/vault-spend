import { usePhoneCopy } from "../../shared/lib/usePhoneCopy";
import type * as React from "react";
import type { ReactNode } from "react";
import type { ImportReview } from "../imports/useImportReview";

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
}: TransactionsPageActionsProps) {
  const unavailable = busy || importReview.pendingImport !== null || !dataLoaded;
  // Files are brought in on the computer.
  const phoneCopy = usePhoneCopy();
  return (
    <div className="import-controls">
      {!narrow && !phoneCopy && (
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
          <div className={moreMenuClosing ? "more-menu-panel more-menu-panel-closing" : "more-menu-panel"}>
            {narrow && (
              <>
                {!phoneCopy && (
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
                )}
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
          </div>
        )}
      </div>
    </div>
  );
}
