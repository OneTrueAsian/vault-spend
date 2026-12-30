//! Imports: writing a reviewed import file all at once, or not at all.

use super::transactions::{NotesError, normalize_notes};
use super::{CategorySource, MATCH_WINDOW_DAYS, Store};
use crate::csv_loader::ColumnNames;
use crate::models::Transaction;
use chrono::NaiveDate;
use rusqlite::{OptionalExtension, params};
use rust_decimal::Decimal;
use std::collections::{BTreeMap, BTreeSet};
use std::str::FromStr;

/// Which account an imported row goes into.
#[derive(Debug, Clone, PartialEq)]
pub enum ImportAccount {
    /// An account the person already has, by id.
    Existing(i64),
    /// An existing account named by the file, matched without regard to case. Never creates one.
    Named(String),
}

/// How an imported row's category was settled on the review screen.
#[derive(Debug, Clone, PartialEq)]
pub enum RowCategory {
    /// The row's `transaction.category` as given: the file's own category matched to one of the
    /// person's, or the panel's choice for it. Saved with no source, as file categories always were.
    AsFiled,
    /// A rule's or the auto-categorizer's answer, saved with its source and confidence.
    Guess {
        category: String,
        source: CategorySource,
        confidence: Option<f64>,
    },
    /// The person picked this category for the row: saved as theirs, and taught as a rule.
    Chosen(String),
    /// The person chose to leave the row uncategorized.
    LeaveUncategorized,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ImportBatchRow {
    pub account: ImportAccount,
    pub transaction: Transaction,
    pub tags: Vec<String>,
    pub notes: Option<String>,
    pub category: RowCategory,
}

/// Everything one reviewed import writes, in file order.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct ImportBatch {
    pub rows: Vec<ImportBatchRow>,
    /// File categories the person chose to add to their list.
    pub create_categories: Vec<String>,
    /// File category names to remember, each with the person's category it means.
    pub remember: Vec<(String, String)>,
    /// File category names whose remembered choice is forgotten.
    pub forget: Vec<String>,
    /// The account the import was started from and its "Flip the signs" answer, offered again next time.
    pub sign_preference: Option<(i64, bool)>,
    /// The account the import was started from and the CSV columns the person matched, offered again next time.
    pub column_names: Option<(i64, ColumnNames)>,
    /// Positions in `rows` the bank marked as still pending.
    pub pending: BTreeSet<usize>,
    /// Positions in `rows` the person said are a waiting transaction, each with its id. That
    /// transaction takes the row's date and description instead of the row being added.
    pub matches: BTreeMap<usize, i64>,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct ImportBatchOutcome {
    /// The new transactions' ids, in file order.
    pub inserted_ids: Vec<i64>,
    /// The transactions that were matched instead of added, in file order.
    pub matched_ids: Vec<i64>,
    /// Each (description, category) the person chose for a row, in file order, for the caller to
    /// teach its in-memory rules once the import is saved (the stored rules already have them).
    pub taught: Vec<(String, String)>,
}

#[derive(Debug)]
pub enum ImportBatchError {
    UnknownAccount(i64),
    UnknownNamedAccount(String),
    UnknownCategory(String),
    Notes(NotesError),
    MatchChanged,
    Db(rusqlite::Error),
}

impl std::fmt::Display for ImportBatchError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ImportBatchError::UnknownAccount(_) => write!(f, "One of the accounts chosen for this import no longer exists. Nothing was imported."),
            ImportBatchError::UnknownNamedAccount(name) => {
                write!(
                    f,
                    "There's no account called \"{name}\". Choose an existing account before importing. Nothing was imported."
                )
            }
            ImportBatchError::UnknownCategory(name) => {
                write!(f, "There's no category called \"{name}\" to file those rows under. Nothing was imported.")
            }
            ImportBatchError::Notes(e) => write!(f, "{e}"),
            ImportBatchError::MatchChanged => write!(
                f,
                "A transaction this import was going to match has changed. Review it again before importing. Nothing was imported."
            ),
            ImportBatchError::Db(e) => write!(f, "{e}"),
        }
    }
}

impl std::error::Error for ImportBatchError {}

impl From<rusqlite::Error> for ImportBatchError {
    fn from(e: rusqlite::Error) -> Self {
        ImportBatchError::Db(e)
    }
}

impl From<NotesError> for ImportBatchError {
    fn from(e: NotesError) -> Self {
        match e {
            NotesError::Db(e) => ImportBatchError::Db(e),
            other => ImportBatchError::Notes(other),
        }
    }
}

impl Store {
    /// Writes a reviewed import in one transaction: the categories it adds, every
    /// row (in file order) with its tags, notes and settled category, the rules taught by the
    /// person's own choices, the remembered file categories, and the sign answer. Any failure
    /// leaves the database exactly as it was. A category a row is filed under must already be one
    /// of the person's or be in `create_categories`; a guess never adds one. Every destination
    /// account must already exist; transaction imports never create accounts.
    pub fn commit_import_batch(&self, batch: &ImportBatch) -> Result<ImportBatchOutcome, ImportBatchError> {
        let sql_tx = self.write_scope()?;
        let outcome = self.write_import_batch(batch)?;
        sql_tx.commit()?;
        Ok(outcome)
    }

    pub(super) fn write_import_batch(&self, batch: &ImportBatch) -> Result<ImportBatchOutcome, ImportBatchError> {
        for name in &batch.create_categories {
            self.create_category(name.trim(), None)?;
        }
        let mut outcome = ImportBatchOutcome::default();
        for (position, row) in batch.rows.iter().enumerate() {
            let account_id = match &row.account {
                ImportAccount::Existing(id) => {
                    let exists: bool = self
                        .conn
                        .query_row("SELECT EXISTS(SELECT 1 FROM accounts WHERE id = ?1)", params![id], |r| r.get(0))?;
                    if !exists {
                        return Err(ImportBatchError::UnknownAccount(*id));
                    }
                    *id
                }
                ImportAccount::Named(name) => self
                    .find_account_by_name(name)?
                    .ok_or_else(|| ImportBatchError::UnknownNamedAccount(name.clone()))?,
            };
            let notes = normalize_notes(row.notes.as_deref())?;
            if let Some(&id) = batch.matches.get(&position) {
                // A second row for the same transaction would overwrite the first.
                if outcome.matched_ids.contains(&id) {
                    return Err(ImportBatchError::MatchChanged);
                }
                self.write_match(id, account_id, row, notes.as_deref(), batch.pending.contains(&position), &mut outcome)?;
                continue;
            }
            let mut tx = row.transaction.clone();
            tx.category = match &row.category {
                RowCategory::AsFiled => match &tx.category {
                    Some(name) => Some(self.registered(name)?),
                    None => None,
                },
                _ => None,
            };
            let id = self.save_transactions_with_ids(account_id, std::slice::from_ref(&tx))?[0];
            for tag in &row.tags {
                self.add_tag(id, tag)?;
            }
            if let Some(notes) = &notes {
                self.conn
                    .execute("UPDATE transactions SET notes = ?1 WHERE id = ?2", params![notes, id])?;
            }
            match &row.category {
                RowCategory::AsFiled | RowCategory::LeaveUncategorized => {}
                RowCategory::Guess {
                    category,
                    source,
                    confidence,
                } => {
                    let category = self.registered(category)?;
                    self.set_category(id, &category, *source, *confidence)?;
                }
                RowCategory::Chosen(category) => {
                    let category = self.registered(category)?;
                    self.set_category(id, &category, CategorySource::User, None)?;
                    self.upsert_rule(row.transaction.description.trim(), &category)?;
                    outcome.taught.push((row.transaction.description.clone(), category));
                }
            }
            if batch.pending.contains(&position) {
                self.set_awaiting_bank(id, true)?;
            }
            outcome.inserted_ids.push(id);
        }
        for (file_category, category) in &batch.remember {
            match self.set_import_category_mapping(file_category, category) {
                // a file category with no name has nothing to be remembered by
                Ok(()) | Err(super::ImportCategoryError::EmptyFileCategory) => {}
                Err(super::ImportCategoryError::UnknownCategory(name)) => return Err(ImportBatchError::UnknownCategory(name)),
                Err(super::ImportCategoryError::Db(e)) => return Err(ImportBatchError::Db(e)),
            }
        }
        for file_category in &batch.forget {
            self.remove_import_category_mapping(file_category)?;
        }
        if let Some((account_id, flip)) = batch.sign_preference {
            self.set_account_import_flip_signs(account_id, flip)?;
        }
        if let Some((account_id, names)) = &batch.column_names {
            self.set_account_import_columns(*account_id, names)?;
        }
        Ok(outcome)
    }

    /// Turns the waiting transaction `id` into the bank's `row`: its date and description are
    /// taken, and the file fills only what the transaction has none of. Checked again here, since
    /// the review it was chosen on may be out of date.
    fn write_match(
        &self,
        id: i64,
        account_id: i64,
        row: &ImportBatchRow,
        notes: Option<&str>,
        pending: bool,
        outcome: &mut ImportBatchOutcome,
    ) -> Result<(), ImportBatchError> {
        let entry = self
            .conn
            .query_row(
                "SELECT date, amount, notes,
                        category IS NOT NULL OR EXISTS(SELECT 1 FROM transaction_splits s WHERE s.transaction_id = transactions.id)
                 FROM transactions WHERE id = ?1 AND account_id = ?2 AND awaiting_bank = 1 AND deleted_at IS NULL",
                params![id, account_id],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, Option<String>>(2)?,
                        r.get::<_, bool>(3)?,
                    ))
                },
            )
            .optional()?;
        let Some((date, amount, own_notes, categorized)) = entry else {
            return Err(ImportBatchError::MatchChanged);
        };
        let tx = &row.transaction;
        let date = NaiveDate::parse_from_str(&date, "%Y-%m-%d").expect("date stored by this crate must be valid");
        let amount = Decimal::from_str(&amount).expect("amount stored by this crate must be valid");
        if amount != tx.amount || (tx.date - date).num_days().abs() > MATCH_WINDOW_DAYS {
            return Err(ImportBatchError::MatchChanged);
        }

        // The bank's way of writing the same amount (-6.00 for -6), so the fingerprint rebuilt below is the
        // row's own and the next import of this file finds it "Already added".
        self.conn
            .execute("UPDATE transactions SET amount = ?1 WHERE id = ?2", params![tx.amount.to_string(), id])?;
        self.update_transaction_date(id, tx.date)?;
        self.update_transaction_description(id, &tx.description)?;
        self.set_awaiting_bank(id, pending)?;
        for tag in &row.tags {
            self.add_tag(id, tag)?;
        }
        if let Some(notes) = notes.filter(|_| own_notes.is_none_or(|n| n.trim().is_empty())) {
            self.conn
                .execute("UPDATE transactions SET notes = ?1 WHERE id = ?2", params![notes, id])?;
        }
        if !categorized {
            match &row.category {
                RowCategory::AsFiled => {
                    if let Some(name) = &tx.category {
                        let category = self.registered(name)?;
                        self.conn
                            .execute("UPDATE transactions SET category = ?1 WHERE id = ?2", params![category, id])?;
                    }
                }
                RowCategory::LeaveUncategorized => {}
                RowCategory::Guess {
                    category,
                    source,
                    confidence,
                } => {
                    let category = self.registered(category)?;
                    self.set_category(id, &category, *source, *confidence)?;
                }
                RowCategory::Chosen(category) => {
                    let category = self.registered(category)?;
                    self.set_category(id, &category, CategorySource::User, None)?;
                    self.upsert_rule(tx.description.trim(), &category)?;
                    outcome.taught.push((tx.description.clone(), category));
                }
            }
        }
        outcome.matched_ids.push(id);
        Ok(())
    }

    /// The person's spelling of `name`, or `UnknownCategory` when they don't have it.
    fn registered(&self, name: &str) -> Result<String, ImportBatchError> {
        self.find_category(name)?
            .ok_or_else(|| ImportBatchError::UnknownCategory(name.trim().to_string()))
    }
}
