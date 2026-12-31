import { isPhone } from "../../shared/lib/isPhone";
import { Fragment, useLayoutEffect, useRef, useState, type ComponentProps } from "react";
import "../transactions/Transactions.css";
import { ImportCategoryReconcile, type CategoryChoice } from "../../shared/ui/ImportCategoryReconcile";
import { ImportNeedsChoice } from "./ImportNeedsChoice";
import { RowProblemList } from "./RowProblemList";
import { MenuSelect } from "../../shared/ui/MenuSelect";
import { PageTabs } from "../../shared/ui/PageTabs";
import { ModalShell } from "../../shared/ui/Modal";
import { formatAmount, formatDisplayDate } from "../../shared/lib/format";
import { pickableAccounts } from "../../shared/lib/hiddenAccounts";
import { rowNeedsChoice, splitBankCategories, unansweredMatches, unresolvedRows, type ImportRow } from "../../shared/lib/importResolution";
import type { ImportReview } from "./useImportReview";
import type { Account } from "../../shared/lib/types";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Which transaction a row is, for its controls' accessible names. Two rows with the same
 * description and date get "row N of M" added so no two names are alike. */
function rowName(row: ImportRow, rows: ImportRow[]): string {
  const base = `${row.description}, ${formatDisplayDate(row.date)}`;
  const twins = rows.filter((r) => r.description === row.description && r.date === row.date);
  return twins.length > 1 ? `${base} (row ${rows.indexOf(row) + 1} of ${rows.length})` : base;
}

type ImportTab = "bank" | "needs" | "rows";

/** The import review (see `useImportReview`), as a pop-up over the page so it is in front of the
 * person wherever they had scrolled: the bank's categories they don't have, the rows that need a
 * category, every row with its checkbox and account, and Cancel / Import pinned at the foot.
 * Escape cancels; a click outside doesn't, so a stray click keeps their choices. Renders nothing
 * while no import is being reviewed. */

export function ImportReviewDialog(props: ComponentProps<typeof ImportReviewContent>) {
  return props.review.pendingImport ? <ImportReviewContent {...props} /> : null;
}

function ImportReviewContent({
  review,
  accounts,
  categoryOptions,
  busy,
  onChangeColumns,
}: {
  review: ImportReview;
  accounts: Account[];
  categoryOptions: string[];
  busy: boolean;
  /** Reopens "Match your columns" over the review, to pick other columns for this file. */
  onChangeColumns?: () => void;
}) {
  const {
    includedIndices,
    accountOverrides,
    importCategoryChoices,
    importRowChoices,
    setImportRowChoices,
    toggleIncluded,
    toggleSelectAllImportRows,
    setImportRowAccount,
    updateImportCategoryChoices,
    leaveRestOfRowsUncategorized,
    confirmPendingImport,
    cancelPendingImport,
    dismissFolderReview,
    flipFolderSigns,
    rememberSigns,
    setRememberSigns,
    notice,
    matchAnswers,
    answerMatch,
    matching,
  } = review;
  const pendingImport = review.pendingImport!;
  const folder = pendingImport.folder ?? null;

  const { rows, row_errors, row_problems, unmatched_categories, choice_below } = pendingImport.preview;
  // Rows the bank still shows as pending start unticked (they may change or disappear).
  const pendingAtBank = rows.filter((r) => r.source_pending && !r.is_duplicate).length;
  const accountName = accounts.find((a) => a.id === pendingImport.defaultAccountId)?.name ?? "the selected account";
  const remaining = unresolvedRows(rows, includedIndices, importCategoryChoices, importRowChoices, choice_below, matchAnswers).length;
  // Ticked rows that look like a transaction added by hand, still waiting for "Same purchase" or "Keep both".
  const unanswered = unansweredMatches(rows, includedIndices, matchAnswers);

  const { ask, remembered } = splitBankCategories(unmatched_categories, categoryOptions);
  const allAlreadyAdded = rows.length > 0 && rows.every((row) => row.is_duplicate);
  const nothingNewSelected = allAlreadyAdded && includedIndices.size === 0;
  const table = useRef<HTMLTableElement>(null);
  const focusMatchRow = useRef<number | null>(null);
  const opening: ImportTab = !nothingNewSelected && ask.length > 0 ? "bank" : remaining > 0 ? "needs" : "rows";
  const [tabState, setTabState] = useState(() => ({
    token: pendingImport.preview.review_token,
    bank: ask.length > 0,
    needs: remaining > 0,
    revealed: false,
    selected: opening,
  }));
  // A replacement preview starts a fresh set of sticky tabs, retaining selection if it applies.
  if (tabState.token !== pendingImport.preview.review_token) {
    const stillAvailable = tabState.selected === "bank" ? ask.length > 0 : tabState.selected === "needs" ? remaining > 0 : rows.length > 0;
    setTabState({ token: pendingImport.preview.review_token, bank: ask.length > 0, needs: remaining > 0, revealed: false, selected: stillAvailable ? tabState.selected : opening });
  } else if ((!tabState.bank && ask.length > 0) || (!tabState.needs && remaining > 0)) {
    setTabState({ ...tabState, bank: tabState.bank || ask.length > 0, needs: tabState.needs || remaining > 0 });
  }
  const categoryHeading = useRef<HTMLHeadingElement>(null);
  const focusCategoryHeading = useRef(false);

  useLayoutEffect(() => {
    if (tabState.selected === "needs" && focusCategoryHeading.current) {
      focusCategoryHeading.current = false;
      categoryHeading.current?.focus();
    }
    if (tabState.selected === "rows" && focusMatchRow.current !== null) {
      focusMatch(focusMatchRow.current);
      focusMatchRow.current = null;
    }
  }, [tabState.selected]);

  function focusMatch(index: number) {
    table.current?.querySelector<HTMLButtonElement>(`[data-match-row="${index}"] button`)?.focus();
  }

  function showMatch() {
    const { index } = unanswered[0];
    if (tabState.selected === "rows") {
      focusMatch(index);
      return;
    }
    focusMatchRow.current = index;
    setTabState({ ...tabState, selected: "rows" });
  }

  function reviewCategories() {
    if (tabState.selected === "needs") {
      categoryHeading.current?.focus();
      return;
    }
    focusCategoryHeading.current = true;
    setTabState({ ...tabState, selected: "needs" });
  }

  const listedBankCategories = tabState.revealed ? unmatched_categories : ask;
  const tabs: { id: ImportTab; label: string }[] = [
    ...(tabState.bank ? [{ id: "bank" as const, label: `Bank categories (${listedBankCategories.length})` }] : []),
    ...(tabState.needs ? [{ id: "needs" as const, label: `Needs a category (${remaining})` }] : []),
    { id: "rows", label: `Transactions (${rows.length})` },
  ];

  const footer = (
    <div className="dup-review-actions">
      <div className="import-footer-choices">
        <p id="import-remaining-choices" className="import-remaining-choices" aria-live="polite" data-import-remaining={remaining}>
          {remaining > 0 ? `${count(remaining, "row still needs", "rows still need")} a category` : ""}
        </p>
        {remaining > 0 && !(isPhone() && tabState.selected === "needs") && (
          <button type="button" className="modal-secondary" onClick={reviewCategories} disabled={busy} data-import-review-categories>
            Review categories
          </button>
        )}
        {unanswered.length > 0 && (
          <>
            <p id="import-remaining-matches" className="import-remaining-choices" aria-live="polite">
              {count(unanswered.length, "row may be one you added", "rows may be ones you added")}
            </p>
            <button type="button" className="modal-secondary" onClick={showMatch} disabled={busy} data-import-show-match>
              {unanswered.length === 1 ? "Show it" : "Show them"}
            </button>
          </>
        )}
      </div>
      {folder && nothingNewSelected && (
        <button type="button" className="modal-secondary" onClick={dismissFolderReview} disabled={busy} data-import-dismiss>
          Dismiss
        </button>
      )}
      <button type="button" className={nothingNewSelected ? undefined : "modal-secondary"} onClick={cancelPendingImport} disabled={busy} data-import-cancel>
        {folder ? "Review later" : nothingNewSelected ? "Done" : "Cancel"}
      </button>
      {!nothingNewSelected && (
        <button
          type="button"
          onClick={confirmPendingImport}
          disabled={busy || matching || includedIndices.size === 0 || remaining > 0 || unanswered.length > 0}
          aria-describedby={unanswered.length > 0 ? "import-remaining-choices import-remaining-matches" : "import-remaining-choices"}
          data-import-confirm
        >
          {busy ? "Importing…" : `Import ${count(includedIndices.size, "transaction", "transactions")}`}
        </button>
      )}
    </div>
  );

  return (
    <ModalShell
      title={nothingNewSelected
        ? "These transactions were already added"
        : `Import ${count(includedIndices.size, "transaction", "transactions")} into ${accountName}`}
      onCancel={() => {
        if (!busy) cancelPendingImport();
      }}
      wide
      footer={footer}
      dismissOnOverlayClick={false}
    >
      <div className="import-review-dialog">
        {notice && (
          <p role="alert" className="import-review-notice">
            {notice}
          </p>
        )}
        {folder && (
          <div className="import-review-columns import-review-folder" data-folder-import-note>
            <span>
              From <strong>{folder.fileName}</strong>, found in your watched folder.
              {!folder.sourcePresent && " The original file has left the folder, so this is the copy Vault Spend saved."}
            </span>
            <span data-folder-amount-signs={pendingImport.invertAmounts ? "flipped" : "as-written"}>
              {pendingImport.invertAmounts
                ? "Amounts: this file shows money you spent without a minus sign, so the signs are flipped. Money you spent has a minus sign below."
                : "Amounts: used as the file shows them. Money you spent should have a minus sign below; if it doesn't, flip the signs."}
            </span>
            <button type="button" className="modal-secondary" data-flip-folder-signs onClick={() => void flipFolderSigns()} disabled={busy}>
              Flip amount signs
            </button>
            {pendingImport.invertAmounts !== folder.nameInvert && (
              <label className="import-review-remember" data-folder-remember-signs>
                <input type="checkbox" checked={!!rememberSigns} onChange={(e) => setRememberSigns(e.target.checked)} disabled={busy} /> Use this for future
                exports with this name
              </label>
            )}
          </div>
        )}
        {pendingImport.columnMap && pendingImport.columns && onChangeColumns && (
          <p className="import-review-columns" data-import-columns-note>
            <span>{pendingImport.columns.source === "saved" ? "Using the columns you picked last time." : "Using the columns you picked."}</span>
            <button type="button" className="modal-secondary" data-change-columns onClick={onChangeColumns} disabled={busy}>
              Change columns
            </button>
          </p>
        )}
        {rows.length === 0 ? (
          <p className="dup-review-summary" role="status">
            {row_errors > 0
              ? `No transactions could be read from this file. ${count(row_errors, "row", "rows")} couldn't be read.`
              : "No transactions were found in this file. Check that it is a bank download (CSV, Excel workbook, OFX, QFX or QIF), or try downloading it again."}
          </p>
        ) : (
          <p className="dup-review-summary">
            {nothingNewSelected
              ? `${count(rows.length, "transaction was skipped because it was", "transactions were skipped because they were")} already added. Tick any row you want to import anyway.`
              : "Untick anything you don't want. You can change the account on any row."}
            {row_errors > 0 && ` ${count(row_errors, "row", "rows")} couldn't be read.`}
            {pendingAtBank > 0 && (
              <span data-import-pending-unticked>
                {" "}
                {count(pendingAtBank, "row the bank still shows as pending starts", "rows the bank still shows as pending start")} unticked, as
                {pendingAtBank === 1 ? " it" : " they"} may still change. Tick {pendingAtBank === 1 ? "it" : "them"} to import now.
              </span>
            )}
          </p>
        )}
        <RowProblemList problems={row_problems} />
        {rows.length > 0 && remembered.length > 0 && !tabState.revealed && (
          <p className="import-review-remembered">
            Using your choices from last time for {count(remembered.length, "bank category", "bank categories")}.{" "}
            <button type="button" className="modal-secondary" aria-label="Change your choices from last time" disabled={busy}
              onClick={() => setTabState({ ...tabState, bank: true, revealed: true, selected: "bank" })}>
              Change
            </button>
          </p>
        )}
        {rows.length > 0 && (
          <PageTabs<ImportTab>
            key={pendingImport.preview.review_token}
            tabs={tabs}
            initial={opening}
            selected={tabState.selected}
            onSelect={(selected) => setTabState({ ...tabState, selected })}
            idPrefix="import-review"
            label="Import sections"
            className="import-review-tabs"
            render={(id) => id === "bank" ? (
                <ImportCategoryReconcile
                  unmatched={listedBankCategories}
                  categories={categoryOptions}
                  choices={importCategoryChoices}
                  disabled={busy}
                  rows={rows}
                  included={includedIndices}
                  onChange={(name, choice) => updateImportCategoryChoices({ ...importCategoryChoices, [name]: choice })}
                  onSetAll={(action) =>
                    updateImportCategoryChoices({ ...importCategoryChoices, ...Object.fromEntries(listedBankCategories.map((u) => [u.name, { action } as CategoryChoice])) })
                  }
                />
            ) : id === "needs" ? (remaining === 0 ? <p role="status">No rows still need a category choice.</p> : (
                <ImportNeedsChoice
                  rows={rows.filter((r) => includedIndices.has(r.index) && rowNeedsChoice(r, importCategoryChoices, choice_below, matchAnswers))}
                  categories={categoryOptions}
                  choices={importRowChoices}
                  disabled={busy}
                  onChoose={(index, category) => setImportRowChoices((prev) => new Map(prev).set(index, category))}
                  onLeaveRest={leaveRestOfRowsUncategorized}
                  headingRef={categoryHeading}
                />
            )) : (
                <div className="dup-review-table-scroll">
                  <table className="dup-review-table" ref={table}>
                    <thead>
                      <tr>
                        <th className="dup-review-check">
                          <input
                            type="checkbox"
                            checked={rows.length > 0 && rows.every((r) => includedIndices.has(r.index))}
                            onChange={toggleSelectAllImportRows}
                            disabled={busy}
                            aria-label="Select all"
                          />
                        </th>
                        <th>Date</th>
                        <th>Description</th>
                        <th className="amount-col">Amount</th>
                        <th>Account</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => {
                        const match = includedIndices.has(row.index) ? row.hand_match : null;
                        const answer = matchAnswers.get(row.index);
                        return (
                        <Fragment key={row.index}>
                        <tr className={row.is_duplicate ? "import-row-duplicate" : match ? "import-row-matched" : undefined}>
                          <td className="dup-review-check">
                            <input
                              type="checkbox"
                              checked={includedIndices.has(row.index)}
                              onChange={() => toggleIncluded(row.index)}
                              disabled={busy}
                              aria-label={`Include ${rowName(row, rows)}`}
                            />
                          </td>
                          <td className="date-cell">{formatDisplayDate(row.date)}</td>
                          <td>{row.description}</td>
                          <td className="amount-col">{formatAmount(row.amount)}</td>
                          <td>
                            <MenuSelect
                              ariaLabel={`Account for "${row.description}"`}
                              value={String(accountOverrides.get(row.index) ?? pendingImport.defaultAccountId)}
                              onChange={(v) => setImportRowAccount(row.index, Number(v))}
                              disabled={busy}
                              options={pickableAccounts(accounts, accountOverrides.get(row.index) ?? pendingImport.defaultAccountId).map((a) => ({ value: String(a.id), label: a.name }))}
                            />
                            {row.account_name && !accounts.some((a) => a.name.toLowerCase() === row.account_name!.toLowerCase()) && (
                              <div className="account-col" title="Account name from the file. Import uses the existing account selected above.">
                                CSV: {row.account_name}
                              </div>
                            )}
                          </td>
                          <td className="source-col">{row.is_duplicate ? "Already added" : match ? "Looks like one you added" : row.source_pending ? "Pending at bank" : "New"}</td>
                        </tr>
                        {match && (
                          <tr className="import-match-row" data-match-row={row.index}>
                            <td />
                            <td colSpan={5}>
                              <div className="import-match">
                                <span>
                                  You added: "{match.description}" on {formatDisplayDate(match.date)}, {formatAmount(match.amount)}
                                </span>
                                {(["same", "separate"] as const).map((choice) => {
                                  const label = choice === "same" ? "Same purchase" : "Keep both";
                                  return (
                                    <button
                                      key={choice}
                                      type="button"
                                      className="modal-secondary"
                                      aria-pressed={answer === choice}
                                      aria-label={`${label} for ${rowName(row, rows)}`}
                                      onClick={() => answerMatch(row.index, choice)}
                                      disabled={busy || matching}
                                    >
                                      {label}
                                    </button>
                                  );
                                })}
                              </div>
                            </td>
                          </tr>
                        )}
                        </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
            )}
          />
        )}
      </div>
    </ModalShell>
  );
}
