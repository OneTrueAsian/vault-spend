//! Commands: importing files (preview, settle, commit), the sign question, and the setup-data template.

use super::*;
use crate::commands::phone_record as phone;
use budget_core::csv_loader::{self, ColumnGuess, ColumnMap, CsvInspection, LoadResult};

/// Where an import's rows come from: a file the person picked, or the saved copy of an export a
/// watched folder found (VS-102). Both go through the same loaders, checks and commit.
pub(crate) enum ImportSource<'a> {
    Path(&'a str),
    Saved { file_name: &'a str, bytes: &'a [u8] },
}

impl ImportSource<'_> {
    fn name(&self) -> &str {
        match self {
            ImportSource::Path(path) => path,
            ImportSource::Saved { file_name, .. } => file_name,
        }
    }

    /// The rows, read the same way for preview and commit. A saved export always goes to its
    /// mapping's account, so any Account column it has is not used to pick another one.
    fn load(&self, invert_amounts: bool, map: Option<&ColumnMap>) -> Result<LoadResult, String> {
        match self {
            ImportSource::Path(path) => importer::load_transactions(path, invert_amounts, map).map_err(|e| e.to_string()),
            ImportSource::Saved { file_name, bytes } => {
                let mut loaded = importer::load_transactions_from_bytes(file_name, bytes, invert_amounts, map).map_err(|e| e.to_string())?;
                if loaded.transactions.len() + loaded.errors.len() > budget_core::folder_import::MAX_FILE_ROWS {
                    return Err(format!(
                        "This export has more than {} rows, so it isn't imported. Export a shorter date range from your bank.",
                        budget_core::folder_import::MAX_FILE_ROWS
                    ));
                }
                loaded.account_names = vec![None; loaded.transactions.len()];
                Ok(loaded)
            }
        }
    }
}

#[cfg(test)]
mod tests;

#[derive(Serialize, Debug)]
pub struct ImportSummary {
    pub inserted: usize,
    pub row_errors: usize,
    /// The new transactions' ids, so the app can open its review inbox on exactly them.
    pub inserted_ids: Vec<i64>,
    /// Rows the person matched with a transaction already there; not counted in `inserted`.
    pub matched: usize,
    /// How many transfer pairs were linked automatically as part of this import
    /// (0 unless the Settings switch is on).
    pub auto_linked: usize,
}

/// One row the loader could not read, in words for the review screen. The preview is only sent
/// to the screen (never logged or stored).
#[derive(Serialize, Debug)]
pub struct RowProblemDto {
    pub row_number: usize,
    pub preview: Option<String>,
    pub reason: String,
}

fn row_problems(errors: &[csv_loader::RowError]) -> Vec<RowProblemDto> {
    errors
        .iter()
        .map(|e| RowProblemDto {
            row_number: e.row_number,
            preview: e.preview.clone(),
            reason: budget_core::row_problem::plain_row_reason(&e.message),
        })
        .collect()
}

/// A setup-data row's section goes in front of its cells, since its line number alone doesn't say which list it is in.
fn setup_row_problems(errors: &[budget_core::setup_import::RowError]) -> Vec<RowProblemDto> {
    errors
        .iter()
        .map(|e| RowProblemDto {
            row_number: e.row_number,
            preview: Some(match &e.preview {
                Some(cells) => format!("{}: {cells}", e.section),
                None => e.section.clone(),
            }),
            reason: budget_core::row_problem::plain_row_reason(&e.message),
        })
        .collect()
}

/// One parsed CSV row awaiting the user's review — every row is shown, not
/// just duplicates, so the user can pick which to include and which
/// account each belongs to before anything is written.
#[derive(Serialize)]
pub struct ImportRow {
    pub index: usize,
    pub date: String,
    pub description: String,
    pub amount: String,
    pub is_duplicate: bool,
    /// The bank marked this row as still pending (a "pending" column). It starts unchecked.
    pub source_pending: bool,
    /// The row's own Account column, when the source file has one. A matching existing account
    /// is preselected; an unfamiliar name uses the selected default account. The user can pick
    /// another existing account on the review screen. Transaction imports never create accounts.
    pub account_name: Option<String>,
    /// The row's own Category column, when the file has one (a bank's CSV export does) —
    /// what the file calls it, not necessarily a category the person has.
    pub category: Option<String>,
    /// The person's category the file's one matches (any casing), in their spelling.
    pub matched_category: Option<String>,
    /// What the rules or the auto-categorizer would file the row under, for every row without a
    /// `matched_category` (see `budget_core::import_resolution::row_facts`).
    pub suggestion: Option<SuggestionDto>,
    /// A transaction still waiting for the bank that this row may be (see `Store::suggest_hand_matches`).
    pub hand_match: Option<HandMatchDto>,
}

#[derive(Serialize, Debug, Clone)]
pub struct HandMatchDto {
    pub transaction_id: i64,
    pub date: String,
    pub description: String,
    pub amount: String,
    /// It has a category or splits already, so the row needs none.
    pub categorized: bool,
}

#[derive(Serialize, Debug)]
pub struct RowMatchDto {
    pub index: usize,
    pub hand_match: HandMatchDto,
}

#[derive(Serialize)]
pub struct ImportPreview {
    pub rows: Vec<ImportRow>,
    pub row_errors: usize,
    /// Each unreadable row (`row_errors` of them), for the review screen to list.
    pub row_problems: Vec<RowProblemDto>,
    /// Category names the file uses that the person doesn't have. Nothing is created for
    /// these unless the review screen sends back a `Create` choice for them.
    pub unmatched_categories: Vec<UnmatchedCategoryDto>,
    /// A fingerprint of the file as reviewed; `commit_import` refuses a file that changed since.
    pub review_token: String,
    /// A guess less sure than this waits for the person's choice (`IMPORT_CHOICE_BELOW`).
    pub choice_below: f64,
}

/// A rule's or the auto-categorizer's answer for one row, as the review screen sees it.
#[derive(Serialize)]
pub struct SuggestionDto {
    pub category: String,
    /// "rule" or "guess" (the auto-categorizer).
    pub source: &'static str,
    pub confidence: Option<f64>,
}

impl From<budget_core::import_resolution::Suggestion> for SuggestionDto {
    fn from(s: budget_core::import_resolution::Suggestion) -> Self {
        SuggestionDto {
            category: s.category,
            source: match s.source {
                CategorySource::Rule => "rule",
                _ => "guess",
            },
            confidence: s.confidence,
        }
    }
}

#[derive(Serialize)]
pub struct UnmatchedCategoryDto {
    pub name: String,
    pub count: usize,
    /// The category the person mapped this name to on an earlier import, filled in for them.
    pub remembered_category: Option<String>,
}

/// What the review screen decided for one unmatched file category (see `commit_import`).
#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum CategoryChoiceDto {
    /// File the rows under this existing category.
    MapTo { category: String },
    /// Add the file's category to the person's list.
    Create,
    /// Import the rows without a category.
    Skip,
}

impl From<CategoryChoiceDto> for ImportCategoryChoice {
    fn from(choice: CategoryChoiceDto) -> Self {
        match choice {
            CategoryChoiceDto::MapTo { category } => ImportCategoryChoice::MapTo(category),
            CategoryChoiceDto::Create => ImportCategoryChoice::Create,
            CategoryChoiceDto::Skip => ImportCategoryChoice::Skip,
        }
    }
}

/// Parses the file and flags which rows already exist in whichever account
/// each row will actually land in — every row is returned, not just
/// duplicates, so the review screen can show the whole import and let the
/// user decide, row by row, what to include and which account it actually
/// belongs to.
///
/// Each row's account is resolved the same way `commit_import` resolves it
/// (its own Account column, looked up by name — read-only here, via
/// `find_account_by_name`, since a preview must never create an account as
/// a side effect — else `account_id`, the one picked before the file was
/// chosen) *before* checking duplicates, so a row destined for account B
/// is checked against B's own history, not whatever `account_id` happens
/// to be. Checking every row against a single fixed account regardless of
/// its file-specified destination previously meant a genuine duplicate in
/// a different account came back `is_duplicate: false` here — silently
/// contradicting what committing that same row actually does.
#[derive(Serialize)]
pub struct ImportSignCounts {
    pub positive: usize,
    pub negative: usize,
}

/// A column choice is positions in the header row it was made from. Refuses a file whose header row is no longer
/// that one (it was edited or swapped after the choice), so positions are never applied to a different layout.
fn check_chosen_headers(path: &str, loaded: &LoadResult, column_map: Option<&ColumnMap>, chosen_from: Option<&[String]>) -> Result<(), String> {
    match (column_map, chosen_from) {
        (Some(_), Some(chosen)) if importer::has_columns(path) && loaded.headers != chosen => {
            Err("This file changed. Start the import again.".to_string())
        }
        _ => Ok(()),
    }
}

/// How many of a file's amounts are positive and how many negative, as written in the file — read before
/// the "Which way do the amounts go?" question, so a credit card's export that shows charges as positive can
/// be recognised and "Flip the signs" suggested. Reads the file only; nothing is stored.
#[tauri::command]
pub fn count_import_signs(path: String, column_map: Option<ColumnMap>, column_headers: Option<Vec<String>>) -> Result<ImportSignCounts, String> {
    let loaded = importer::load_transactions(&path, false, column_map.as_ref()).map_err(|e| e.to_string())?;
    check_chosen_headers(&path, &loaded, column_map.as_ref(), column_headers.as_deref())?;
    Ok(ImportSignCounts {
        positive: loaded
            .transactions
            .iter()
            .filter(|t| t.amount.is_sign_positive() && !t.amount.is_zero())
            .count(),
        negative: loaded
            .transactions
            .iter()
            .filter(|t| t.amount.is_sign_negative() && !t.amount.is_zero())
            .count(),
    })
}

/// What the "match your columns" step needs to know about a file before it is read.
#[derive(Serialize)]
pub struct ColumnInspectionDto {
    /// "ok" (nothing to match), "saved" (the account's remembered choice fits; `map` is it) or "needs_mapping".
    pub status: String,
    pub headers: Vec<String>,
    pub sample_rows: Vec<Vec<String>>,
    pub missing: Vec<String>,
    pub guess: ColumnGuess,
    pub map: Option<ColumnMap>,
}

/// Looks at a file's header row to see whether the importer can find the columns it needs.
/// Reads the file only; nothing is stored.
#[tauri::command]
pub fn inspect_import_columns(path: String, account_id: i64, state: tauri::State<AppStateHandle>) -> Result<ColumnInspectionDto, String> {
    let state = state.lock()?;
    inspect_import_columns_for(&state, &path, account_id)
}

fn inspect_import_columns_for(state: &AppState, path: &str, account_id: i64) -> Result<ColumnInspectionDto, String> {
    let inspection = importer::inspect_columns(path).map_err(|e| e.to_string())?;
    column_inspection_dto(state, inspection, account_id)
}

/// The column-matching answer for a file's header row: nothing to match (OFX/QFX/QIF, or every
/// column found by name), the account's remembered choice, or the person's pick needed.
pub(crate) fn column_inspection_dto(state: &AppState, inspection: Option<CsvInspection>, account_id: i64) -> Result<ColumnInspectionDto, String> {
    let Some(inspection) = inspection else {
        return Ok(ColumnInspectionDto {
            status: "ok".to_string(),
            headers: Vec::new(),
            sample_rows: Vec::new(),
            missing: Vec::new(),
            guess: ColumnGuess {
                date: None,
                description: None,
                amount: None,
                debit: None,
                credit: None,
            },
            map: None,
        });
    };
    let mut guess = inspection.guess;
    let (status, map) = if inspection.missing.is_empty() {
        ("ok", None)
    } else {
        let saved = state.store.account_import_columns(account_id).map_err(|e| e.to_string())?;
        match saved.as_ref().and_then(|names| names.resolve(&inspection.headers)) {
            Some(map) => ("saved", Some(map)),
            None => {
                // Some remembered names may still be in this file: start the picker from those.
                if let Some(names) = &saved {
                    let remembered = names.partial_guess(&inspection.headers);
                    // Keep to the remembered kind of amount: one column, or separate money out / money in.
                    let split = matches!(names.amount, csv_loader::AmountNames::DebitCredit { .. });
                    guess = ColumnGuess {
                        date: remembered.date.or(guess.date),
                        description: remembered.description.or(guess.description),
                        amount: if split { None } else { remembered.amount.or(guess.amount) },
                        debit: if split { remembered.debit.or(guess.debit) } else { None },
                        credit: if split { remembered.credit.or(guess.credit) } else { None },
                    };
                }
                ("needs_mapping", None)
            }
        }
    };
    Ok(ColumnInspectionDto {
        status: status.to_string(),
        headers: inspection.headers,
        sample_rows: inspection.sample_rows,
        missing: inspection.missing,
        guess,
        map,
    })
}

#[tauri::command]
pub fn preview_import(
    path: String,
    invert_amounts: bool,
    account_id: i64,
    column_map: Option<ColumnMap>,
    column_headers: Option<Vec<String>>,
    state: tauri::State<AppStateHandle>,
) -> Result<ImportPreview, String> {
    let mut state = state.lock()?;
    preview_import_for(
        &mut state,
        &path,
        invert_amounts,
        account_id,
        column_map.as_ref(),
        column_headers.as_deref(),
    )
}

/// A file can identify an existing account, but cannot create one. Preview and commit use the
/// same fallback so duplicate detection and the displayed destination agree with what is saved.
fn resolve_import_account(state: &AppState, file_name: Option<&str>, default_account_id: i64) -> Result<i64, String> {
    match file_name {
        Some(name) => state
            .store
            .find_account_by_name(name)
            .map(|id| id.unwrap_or(default_account_id))
            .map_err(|e| e.to_string()),
        None => Ok(default_account_id),
    }
}

/// `preview_import` against an already-locked profile. A pure read: nothing is created or remembered.
pub(crate) fn preview_import_for(
    state: &mut AppState,
    path: &str,
    invert_amounts: bool,
    account_id: i64,
    column_map: Option<&ColumnMap>,
    column_headers: Option<&[String]>,
) -> Result<ImportPreview, String> {
    preview_source(state, &ImportSource::Path(path), invert_amounts, account_id, column_map, column_headers)
}

/// The import preview for either source. A pure read: nothing is created or remembered.
pub(crate) fn preview_source(
    state: &mut AppState,
    source: &ImportSource,
    invert_amounts: bool,
    account_id: i64,
    column_map: Option<&ColumnMap>,
    column_headers: Option<&[String]>,
) -> Result<ImportPreview, String> {
    let loaded = source.load(invert_amounts, column_map)?;
    check_chosen_headers(source.name(), &loaded, column_map, column_headers)?;
    let row_errors = loaded.errors.len();
    let row_problems = row_problems(&loaded.errors);

    let mut resolved_accounts = Vec::with_capacity(loaded.transactions.len());
    for index in 0..loaded.transactions.len() {
        let resolved = resolve_import_account(state, loaded.account_names.get(index).and_then(|o| o.as_deref()), account_id)?;
        resolved_accounts.push(resolved);
    }

    let mut flags = vec![false; loaded.transactions.len()];
    let mut by_account: std::collections::HashMap<i64, Vec<usize>> = std::collections::HashMap::new();
    for (index, &acct) in resolved_accounts.iter().enumerate() {
        by_account.entry(acct).or_default().push(index);
    }
    for (acct, indices) in by_account {
        let group_txns: Vec<_> = indices.iter().map(|&i| loaded.transactions[i].clone()).collect();
        let group_flags = state.store.check_duplicates(acct, &group_txns).map_err(|e| e.to_string())?;
        for (i, flag) in indices.into_iter().zip(group_flags) {
            flags[i] = flag;
        }
    }

    let (history, classifier) = build_classifier(state)?;
    let facts =
        import_resolution::row_facts(&state.store, &loaded.transactions, &state.rules, &history, Some(&classifier)).map_err(|e| e.to_string())?;
    let remembered = state.store.import_category_mappings().map_err(|e| e.to_string())?;
    let review_token = import_resolution::review_token(&loaded);
    state.import_review = Some(Box::new(ImportReview {
        token: review_token.clone(),
        facts: facts.clone(),
    }));

    let mut matches: std::collections::HashMap<usize, HandMatchDto> = hand_matches(state, &loaded, &resolved_accounts)?
        .into_iter()
        .map(|m| (m.index, m.hand_match))
        .collect();
    let rows = loaded
        .transactions
        .iter()
        .zip(flags.iter())
        .zip(facts)
        .enumerate()
        .map(|(index, ((tx, is_duplicate), facts))| ImportRow {
            index,
            date: tx.date.to_string(),
            description: tx.description.clone(),
            amount: tx.amount.to_string(),
            is_duplicate: *is_duplicate,
            source_pending: loaded.source_pending.get(index).copied().unwrap_or(false),
            account_name: loaded.account_names.get(index).cloned().flatten(),
            category: tx.category.as_deref().map(str::trim).filter(|c| !c.is_empty()).map(str::to_string),
            matched_category: facts.matched_category,
            suggestion: facts.suggestion.map(SuggestionDto::from),
            hand_match: matches.remove(&index),
        })
        .collect();

    let unmatched_categories = state
        .store
        .unmatched_import_categories(&loaded.transactions)
        .map_err(|e| e.to_string())?
        .into_iter()
        .map(|u| UnmatchedCategoryDto {
            remembered_category: remembered.get(&import_category_key(&u.name)).cloned(),
            name: u.name,
            count: u.count,
        })
        .collect();

    Ok(ImportPreview {
        rows,
        row_errors,
        row_problems,
        unmatched_categories,
        review_token,
        choice_below: import_resolution::IMPORT_CHOICE_BELOW,
    })
}

/// The suggestions for rows going into `accounts` (one per loaded row). A phone offers none: its
/// import is recorded as new rows, so matching is done on the computer.
fn hand_matches(state: &AppState, loaded: &LoadResult, accounts: &[i64]) -> Result<Vec<RowMatchDto>, String> {
    if phone::records(state)? {
        return Ok(Vec::new());
    }
    let rows: Vec<budget_core::store::BankRow> = loaded
        .transactions
        .iter()
        .enumerate()
        .map(|(index, transaction)| budget_core::store::BankRow {
            index,
            account_id: accounts[index],
            transaction,
            pending: loaded.source_pending.get(index).copied().unwrap_or(false),
        })
        .collect();
    let found = state.store.suggest_hand_matches(&rows).map_err(|e| e.to_string())?;
    Ok(found
        .into_iter()
        .map(|m| RowMatchDto {
            index: m.index,
            hand_match: HandMatchDto {
                transaction_id: m.transaction_id,
                date: m.date.to_string(),
                description: m.description,
                amount: m.amount.to_string(),
                categorized: m.categorized,
            },
        })
        .collect())
}

/// The suggestions again, after the person changed which account some rows go into. A pure read.
pub(crate) fn suggest_matches_for(
    state: &mut AppState,
    source: &ImportSource,
    invert_amounts: bool,
    default_account_id: i64,
    account_overrides: &std::collections::HashMap<usize, i64>,
    column_map: Option<&ColumnMap>,
) -> Result<Vec<RowMatchDto>, String> {
    let loaded = source.load(invert_amounts, column_map)?;
    let accounts = (0..loaded.transactions.len())
        .map(|index| match account_overrides.get(&index) {
            Some(&explicit) => Ok(explicit),
            None => resolve_import_account(state, loaded.account_names.get(index).and_then(|o| o.as_deref()), default_account_id),
        })
        .collect::<Result<Vec<_>, _>>()?;
    hand_matches(state, &loaded, &accounts)
}

/// `suggest_matches_for` for a picked file (`path`) or a saved folder export (`batch_id`).
#[tauri::command]
pub fn suggest_import_matches(
    path: Option<String>,
    batch_id: Option<i64>,
    invert_amounts: bool,
    default_account_id: i64,
    account_overrides: std::collections::HashMap<usize, i64>,
    column_map: Option<ColumnMap>,
    state: tauri::State<AppStateHandle>,
) -> Result<Vec<RowMatchDto>, String> {
    let mut state = state.lock()?;
    let saved;
    let (source, account) = match (path.as_deref(), batch_id) {
        (Some(path), None) => (ImportSource::Path(path), default_account_id),
        (None, Some(id)) => {
            saved = crate::commands::folder_imports::pending_source(&state, id)?;
            let source = ImportSource::Saved {
                file_name: &saved.0.file_name,
                bytes: &saved.1,
            };
            (source, saved.0.account_id)
        }
        _ => return Err("Open the file again to review it.".to_string()),
    };
    suggest_matches_for(&mut state, &source, invert_amounts, account, &account_overrides, column_map.as_ref())
}

/// Inserts exactly the rows the user chose to keep on the review screen.
/// Each row's account is: whatever the user explicitly picked for it on
/// the review screen, if anything; else the row's own Account column from
/// the file, resolved by name to an existing account, case-insensitively; else
/// `default_account_id` (the one picked before the file was chosen), including when the file
/// names an account the person does not have. Transaction imports never create accounts.
/// Unlike the old
/// preview-time duplicate check, nothing here re-decides what counts as a
/// duplicate — the user already made that call by checking or unchecking
/// each row.
///
/// Every row's category is settled before anything is written (see
/// `budget_core::import_resolution`): the file's own category when it is
/// one of the person's, else the review screen's choice for that file
/// category (`category_choices`, falling back to the remembered one), else
/// a sure rule or auto-categorizer answer, else the person's `row_choices`
/// pick for that row (`None` = leave it uncategorized). An included row
/// still needing a choice, a file that changed since `review_token` was
/// issued, or any other bad input refuses the whole import, and nothing is
/// written: the import itself is one transaction.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn commit_import(
    path: String,
    invert_amounts: bool,
    default_account_id: i64,
    review_token: String,
    included_indices: Vec<usize>,
    account_overrides: std::collections::HashMap<usize, i64>,
    category_choices: Option<std::collections::HashMap<String, CategoryChoiceDto>>,
    row_choices: std::collections::HashMap<usize, Option<String>>,
    column_map: Option<ColumnMap>,
    column_headers: Option<Vec<String>>,
    matches: Option<std::collections::HashMap<usize, i64>>,
    state: tauri::State<AppStateHandle>,
) -> Result<ImportSummary, String> {
    let mut state = state.lock()?;
    commit_import_for(
        &mut state,
        CommitImportRequest {
            path,
            invert_amounts,
            default_account_id,
            review_token,
            included_indices,
            account_overrides,
            category_choices,
            row_choices,
            column_map,
            column_headers,
            matches: matches.unwrap_or_default(),
        },
    )
}

/// `commit_import`'s arguments, so the same logic runs against an already-locked profile in tests.
pub struct CommitImportRequest {
    pub path: String,
    pub invert_amounts: bool,
    pub default_account_id: i64,
    pub review_token: String,
    pub included_indices: Vec<usize>,
    pub account_overrides: std::collections::HashMap<usize, i64>,
    pub category_choices: Option<std::collections::HashMap<String, CategoryChoiceDto>>,
    /// A missing key means no choice was made; a `None` value means "Leave uncategorized".
    pub row_choices: std::collections::HashMap<usize, Option<String>>,
    /// The columns the person matched for a file whose headers weren't recognised; remembered for the account on success.
    pub column_map: Option<ColumnMap>,
    /// The header row `column_map` was chosen from; the import is refused if the file's header row has changed.
    pub column_headers: Option<Vec<String>>,
    /// Row index to the waiting transaction the person said it is.
    pub matches: std::collections::HashMap<usize, i64>,
}

pub(crate) fn commit_import_for(state: &mut AppState, req: CommitImportRequest) -> Result<ImportSummary, String> {
    let path = req.path.clone();
    commit_source(state, &ImportSource::Path(&path), None, req)
}

/// A saved folder export being committed: its batch id and the version that was reviewed.
pub(crate) struct StagedCommit {
    pub batch_id: i64,
    pub row_version: i64,
}

/// `commit_import` for either source (`req.path` is not used; the source says where the rows
/// are). A saved export is written, finished and receipted in one transaction, and its account's
/// remembered sign answer is left alone: the folder mapping owns its own amount convention.
pub(crate) fn commit_source(
    state: &mut AppState,
    source: &ImportSource,
    staged: Option<StagedCommit>,
    req: CommitImportRequest,
) -> Result<ImportSummary, String> {
    use budget_core::import_resolution::Automatic;
    use budget_core::store::{ImportAccount, ImportBatch, ImportBatchError, ImportBatchRow, RowCategory};

    let loaded = source.load(req.invert_amounts, req.column_map.as_ref())?;
    check_chosen_headers(source.name(), &loaded, req.column_map.as_ref(), req.column_headers.as_deref())?;
    if import_resolution::review_token(&loaded) != req.review_token {
        return Err("This file changed. Review it again before importing.".to_string());
    }
    let mut row_errors = loaded.errors.len();

    let mut included: Vec<usize> = req.included_indices.clone();
    included.sort_unstable();
    included.dedup();
    if included.iter().any(|&i| i >= loaded.transactions.len()) {
        return Err("This import names a row the file doesn't have. Review it again before importing.".to_string());
    }

    if req.matches.keys().any(|i| !included.contains(i)) {
        return Err(ImportBatchError::MatchChanged.to_string());
    }
    if !req.matches.is_empty() && phone::records(state)? {
        return Err("Matching with transactions you added is done on your computer. Nothing was imported.".to_string());
    }

    // Every row is settled from the profile as it was before this import: the same rules,
    // history and remembered choices for the whole file.
    let sent: std::collections::HashMap<String, ImportCategoryChoice> = req
        .category_choices
        .unwrap_or_default()
        .into_iter()
        .map(|(name, choice)| (name, choice.into()))
        .collect();
    let remembered = state.store.import_category_mappings().map_err(|e| e.to_string())?;
    let panel = import_resolution::effective_panel_choices(&sent, &remembered).map_err(|e| e.to_string())?;
    for choice in panel.values() {
        if let ImportCategoryChoice::MapTo(target) = choice {
            if state.store.find_category(target).map_err(|e| e.to_string())?.is_none() {
                return Err(ImportCategoryError::UnknownCategory(target.trim().to_string()).to_string());
            }
        }
    }
    // Settled the way the review screen showed them: the preview's own results when this is the
    // file it reviewed, worked out again only when there is none (the app restarted, say).
    let facts = match state.import_review.as_ref() {
        Some(review) if review.token == req.review_token && review.facts.len() == loaded.transactions.len() => review.facts.clone(),
        _ => {
            let (history, classifier) = build_classifier(state)?;
            import_resolution::row_facts(&state.store, &loaded.transactions, &state.rules, &history, Some(&classifier)).map_err(|e| e.to_string())?
        }
    };

    let mut categories: std::collections::HashMap<usize, RowCategory> = std::collections::HashMap::new();
    let mut unsettled = 0usize;
    let mut chosen: std::collections::HashSet<usize> = std::collections::HashSet::new();
    // For each matched row, whether the transaction already has a category and a note.
    let mut kept: std::collections::HashMap<usize, (bool, bool)> = std::collections::HashMap::new();
    for (&index, &id) in &req.matches {
        kept.insert(index, state.store.match_has_category_and_note(id).map_err(|e| e.to_string())?);
    }
    for &index in &included {
        if kept.get(&index).is_some_and(|&(categorized, _)| categorized) {
            categories.insert(index, RowCategory::LeaveUncategorized);
            continue;
        }
        let category = match import_resolution::automatic(&facts[index], &panel) {
            Some(Automatic::File(_)) => RowCategory::AsFiled,
            Some(Automatic::Guess(s)) => RowCategory::Guess {
                category: s.category,
                source: s.source,
                confidence: s.confidence,
            },
            None => match req.row_choices.get(&index) {
                None => {
                    unsettled += 1;
                    continue;
                }
                Some(pick) => {
                    chosen.insert(index);
                    match pick {
                        None => RowCategory::LeaveUncategorized,
                        Some(name) => match state.store.find_category(name).map_err(|e| e.to_string())? {
                            Some(spelling) => RowCategory::Chosen(spelling),
                            None => return Err(ImportCategoryError::UnknownCategory(name.trim().to_string()).to_string()),
                        },
                    }
                }
            },
        };
        categories.insert(index, category);
    }
    if unsettled > 0 {
        let rows = if unsettled == 1 {
            "1 more row".to_string()
        } else {
            format!("{unsettled} more rows")
        };
        return Err(format!("Choose a category for {rows}, or leave them uncategorized."));
    }
    // A pick for a row that is unchecked, or that no longer needs one, is a stale screen: refuse it
    // rather than let it override the file's own category or the screen's file-category choice.
    if req.row_choices.keys().any(|i| !chosen.contains(i)) {
        return Err("Some choices no longer match this import. Review it again before importing.".to_string());
    }

    let mut batch = ImportBatch {
        sign_preference: if staged.is_some() {
            None
        } else {
            Some((req.default_account_id, req.invert_amounts))
        },
        ..ImportBatch::default()
    };
    // Remember the person's column choice for the account, by header name. A choice that can't be
    // named (a blank header) is simply not remembered; the import still goes ahead.
    // Only a CSV has columns, and only a choice the names reproduce exactly (a repeated header would
    // otherwise find a different column next time) is remembered.
    if let Some(map) = req.column_map.as_ref().filter(|_| importer::has_columns(source.name())) {
        // Named from the same read that loaded the rows, so it can't describe a different file.
        let headers = &loaded.headers;
        if let Some(names) = map.names(headers).filter(|names| names.resolve(headers).as_ref() == Some(map)) {
            batch.column_names = Some((req.default_account_id, names));
        }
    }
    // Each unfamiliar file category the included rows use, by key, in the file's first spelling.
    let mut used_names: std::collections::BTreeMap<String, String> = std::collections::BTreeMap::new();
    for &index in &included {
        // A row whose note is over the limit is skipped, like any other unreadable row, before
        // anything is written ("skip the bad row, keep the rest").
        let note_ok = loaded
            .notes
            .get(index)
            .and_then(|o| o.as_deref())
            .is_none_or(|n| n.trim().chars().count() <= NOTES_MAX_CHARS);
        // A matched transaction with its own note ignores the file's, so a long one doesn't matter.
        let (categorized, noted) = kept.get(&index).copied().unwrap_or_default();
        if !note_ok && !noted {
            row_errors += 1;
            continue;
        }
        let row_facts = &facts[index];
        let category = categories.remove(&index).expect("every included row was settled above");
        if row_facts.matched_category.is_none() && !categorized {
            if let Some(name) = &row_facts.file_category {
                used_names.entry(import_category_key(name)).or_insert_with(|| name.clone());
            }
        }
        let mut transaction = loaded.transactions[index].clone();
        transaction.category = match (&category, import_resolution::automatic(row_facts, &panel)) {
            (RowCategory::AsFiled, Some(Automatic::File(name))) => Some(name),
            _ => None,
        };
        let account_id = match req.account_overrides.get(&index).copied() {
            Some(explicit) => explicit,
            None => resolve_import_account(state, loaded.account_names.get(index).and_then(|o| o.as_deref()), req.default_account_id)?,
        };
        let account = ImportAccount::Existing(account_id);
        if let Some(&id) = req.matches.get(&index) {
            batch.matches.insert(batch.rows.len(), id);
        }
        if loaded.source_pending.get(index).copied().unwrap_or(false) {
            batch.pending.insert(batch.rows.len());
        }
        batch.rows.push(ImportBatchRow {
            account,
            transaction,
            tags: loaded.tags.get(index).cloned().unwrap_or_default(),
            notes: loaded.notes.get(index).cloned().flatten().filter(|_| note_ok),
            category,
        });
    }
    // Only names the screen actually decided, for rows being imported, change what is remembered:
    // "use one of mine" is remembered, "let the app guess" forgets, "add it" needs no memory.
    for (key, name) in &used_names {
        if let Some(choice) = sent.iter().find(|(n, _)| import_category_key(n) == *key).map(|(_, c)| c) {
            match choice {
                ImportCategoryChoice::MapTo(target) => batch.remember.push((name.clone(), target.clone())),
                ImportCategoryChoice::Skip => batch.forget.push(name.clone()),
                ImportCategoryChoice::Create => {}
            }
        }
        if let Some(ImportCategoryChoice::Create) = panel.get(key) {
            batch.create_categories.push(name.clone());
        }
    }

    let outcome = match staged {
        Some(staged) => {
            let now = chrono::Local::now().naive_local().format("%Y-%m-%dT%H:%M:%S").to_string();
            state
                .store
                .commit_staged_import(&batch, staged.batch_id, staged.row_version, &now)
                .map_err(|e| e.to_string())?
        }
        // A phone records the reviewed rows; the computer writes them again when it syncs.
        None => match phone::import(state, &batch)? {
            Some(outcome) => outcome,
            None => state.store.commit_import_batch(&batch).map_err(|e| e.to_string())?,
        },
    };
    state.import_review = None;
    // The stored rules already have them; the in-memory ones learn only now that the import is saved.
    for (description, category) in &outcome.taught {
        learner::learn_from_correction(&mut state.rules, description, category);
    }

    // The usual passes over older rows run after the import is saved and never undo it: a failure
    // here only goes to the log, since the import itself already succeeded. This import's own rows
    // are left out, so a row the person left uncategorized stays that way.
    let just_imported: std::collections::HashSet<i64> = outcome.inserted_ids.iter().chain(&outcome.matched_ids).copied().collect();
    // On a phone the computer does both, once everything from the phone has arrived.
    let mut auto_linked = 0;
    if !phone::records(state)? {
        if let Err(e) = categorize_uncategorized_except(state, &just_imported) {
            eprintln!("import saved; categorizing older rows failed: {e}");
        }
        match state.store.auto_link_transfers_if_enabled() {
            Ok(linked) => auto_linked = linked.len(),
            Err(e) => eprintln!("import saved; linking transfers failed: {e}"),
        }
    }

    Ok(ImportSummary {
        inserted: outcome.inserted_ids.len(),
        row_errors,
        inserted_ids: outcome.inserted_ids,
        matched: outcome.matched_ids.len(),
        auto_linked,
    })
}

#[derive(Serialize)]
pub struct SetupAccountRowDto {
    pub index: usize,
    pub name: String,
    pub account_type: String,
    pub starting_balance: Option<String>,
    pub institution: Option<String>,
    pub mask: Option<String>,
    pub already_exists: bool,
}

#[derive(Serialize)]
pub struct SetupCategoryRowDto {
    pub index: usize,
    pub name: String,
    pub already_exists: bool,
}

#[derive(Serialize)]
pub struct SetupBudgetRowDto {
    pub index: usize,
    pub category: String,
    pub budget_group: String,
    pub monthly_amount: String,
    pub period: Option<String>,
    pub will_update: bool,
}

#[derive(Serialize)]
pub struct SetupBucketRowDto {
    pub index: usize,
    pub name: String,
    pub target_amount: Option<String>,
    pub target_date: Option<String>,
    pub linked_account_name: Option<String>,
    pub already_exists: bool,
}

#[derive(Serialize)]
pub struct SetupHoldingRowDto {
    pub index: usize,
    pub account_name: String,
    pub symbol: String,
    pub name: Option<String>,
    pub shares: String,
    pub price: String,
    pub cost_basis: String,
    pub asset_class: Option<String>,
    /// Unlike every other section's `already_exists` (a name-uniqueness
    /// check), this flags whether `account_name` actually resolves — a
    /// holding row is dropped entirely when it doesn't (see
    /// `Store::apply_setup_import`), so the review screen can catch a
    /// typo'd account name before committing rather than only reporting it
    /// afterward in the skipped-rows summary.
    pub account_found: bool,
}

#[derive(Serialize)]
pub struct SetupImportPreviewDto {
    pub accounts: Vec<SetupAccountRowDto>,
    pub categories: Vec<SetupCategoryRowDto>,
    pub budgets: Vec<SetupBudgetRowDto>,
    pub buckets: Vec<SetupBucketRowDto>,
    pub holdings: Vec<SetupHoldingRowDto>,
    pub row_errors: usize,
    pub row_problems: Vec<RowProblemDto>,
}

#[derive(Serialize)]
pub struct SetupImportSummaryDto {
    pub accounts_created: usize,
    pub categories_created: usize,
    pub budgets_set: usize,
    pub buckets_created: usize,
    pub holdings_created: usize,
    pub skipped: Vec<String>,
    pub row_errors: usize,
}

fn current_month_key() -> String {
    use chrono::Datelike;
    let today = chrono::Local::now().date_naive();
    format!("{:04}-{:02}", today.year(), today.month())
}

/// Parses the setup template and flags what already exists — a pure read,
/// so the review screen can show what an import would do before anything
/// is written. Same convention as `preview_import`'s duplicate flags.
#[tauri::command]
pub fn preview_setup_import(path: String, state: tauri::State<AppStateHandle>) -> Result<SetupImportPreviewDto, String> {
    let state = state.lock()?;
    let data = budget_core::setup_import::load_setup_csv(&path).map_err(|e| e.to_string())?;

    let today = chrono::Local::now().date_naive();
    let existing_accounts = state.store.list_accounts(today).map_err(|e| e.to_string())?;
    let existing_categories = state.store.list_categories().map_err(|e| e.to_string())?;
    let existing_buckets = state.store.list_buckets().map_err(|e| e.to_string())?;
    let default_period = current_month_key();

    let accounts = data
        .accounts
        .iter()
        .enumerate()
        .map(|(index, row)| SetupAccountRowDto {
            index,
            name: row.name.clone(),
            account_type: row.account_type.clone(),
            starting_balance: row.starting_balance.map(|a| a.to_string()),
            institution: row.institution.clone(),
            mask: row.mask.clone(),
            already_exists: existing_accounts.iter().any(|a| a.account.name.eq_ignore_ascii_case(&row.name)),
        })
        .collect();

    let categories = data
        .categories
        .iter()
        .enumerate()
        .map(|(index, row)| SetupCategoryRowDto {
            index,
            name: row.name.clone(),
            already_exists: existing_categories.iter().any(|c| c.eq_ignore_ascii_case(&row.name)),
        })
        .collect();

    let mut budgets = Vec::with_capacity(data.budgets.len());
    for (index, row) in data.budgets.iter().enumerate() {
        let period = row.period.clone().unwrap_or_else(|| default_period.clone());
        let existing_lines = state.store.list_budgets(&period).map_err(|e| e.to_string())?;
        budgets.push(SetupBudgetRowDto {
            index,
            category: row.category.clone(),
            budget_group: row.budget_group.clone(),
            monthly_amount: row.monthly_amount.to_string(),
            period: row.period.clone(),
            will_update: existing_lines.iter().any(|b| b.category.eq_ignore_ascii_case(&row.category)),
        });
    }

    let buckets = data
        .buckets
        .iter()
        .enumerate()
        .map(|(index, row)| SetupBucketRowDto {
            index,
            name: row.name.clone(),
            target_amount: row.target_amount.map(|a| a.to_string()),
            target_date: row.target_date.map(|d| d.to_string()),
            linked_account_name: row.linked_account_name.clone(),
            already_exists: existing_buckets.iter().any(|b| b.name.eq_ignore_ascii_case(&row.name)),
        })
        .collect();

    let holdings = data
        .holdings
        .iter()
        .enumerate()
        .map(|(index, row)| SetupHoldingRowDto {
            index,
            account_name: row.account_name.clone(),
            symbol: row.symbol.clone(),
            name: row.name.clone(),
            shares: row.shares.to_string(),
            price: row.price.to_string(),
            cost_basis: row.cost_basis.to_string(),
            asset_class: row.asset_class.clone(),
            account_found: existing_accounts.iter().any(|a| a.account.name.eq_ignore_ascii_case(&row.account_name)),
        })
        .collect();

    Ok(SetupImportPreviewDto {
        accounts,
        categories,
        budgets,
        buckets,
        holdings,
        row_errors: data.errors.len(),
        row_problems: setup_row_problems(&data.errors),
    })
}

/// Applies exactly the rows the user kept checked on the review screen —
/// re-parsing the file rather than trusting client-echoed row data back,
/// same reasoning as `commit_import`.
#[tauri::command]
pub fn commit_setup_import(
    path: String,
    included_accounts: Vec<usize>,
    included_categories: Vec<usize>,
    included_budgets: Vec<usize>,
    included_buckets: Vec<usize>,
    included_holdings: Vec<usize>,
    state: tauri::State<AppStateHandle>,
) -> Result<SetupImportSummaryDto, String> {
    let state = state.lock()?;
    let mut data = budget_core::setup_import::load_setup_csv(&path).map_err(|e| e.to_string())?;
    let row_errors = data.errors.len();

    fn keep<T>(rows: Vec<T>, included: &[usize]) -> Vec<T> {
        let included: std::collections::HashSet<usize> = included.iter().copied().collect();
        rows.into_iter()
            .enumerate()
            .filter(|(i, _)| included.contains(i))
            .map(|(_, row)| row)
            .collect()
    }
    data.accounts = keep(data.accounts, &included_accounts);
    data.categories = keep(data.categories, &included_categories);
    data.budgets = keep(data.budgets, &included_budgets);
    data.buckets = keep(data.buckets, &included_buckets);
    data.holdings = keep(data.holdings, &included_holdings);

    let month = current_month_key();
    let outcome = match phone::import_setup(&state, &data, &month)? {
        Some(outcome) => outcome,
        None => state.store.apply_setup_import(&data, &month).map_err(|e| e.to_string())?,
    };

    Ok(SetupImportSummaryDto {
        accounts_created: outcome.accounts_created,
        categories_created: outcome.categories_created,
        budgets_set: outcome.budgets_set,
        buckets_created: outcome.buckets_created,
        holdings_created: outcome.holdings_created,
        skipped: outcome.skipped,
        row_errors,
    })
}
