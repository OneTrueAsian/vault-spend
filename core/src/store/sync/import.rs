//! A file import made on the phone. What travels is the settled rows the person reviewed, never the
//! file, and the computer writes them the way it writes its own imports.
use super::*;
use crate::csv_loader::ColumnNames;
use crate::holding_import::HoldingInput;
use crate::models::Transaction;
use crate::store::{CategorySource, ImportAccount, ImportBatch, ImportBatchError, ImportBatchRow, RowCategory};
use rusqlite::OptionalExtension;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// One import is one change, so it may be larger than other changes, but must still fit one upload.
pub(super) const MAX_IMPORT_ENTRY_BYTES: usize = 2 * 1024 * 1024;

/// Accounts are positions in the change's account references.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Wire {
    rows: Vec<WireRow>,
    create_categories: Vec<String>,
    remember: Vec<(String, String)>,
    forget: Vec<String>,
    flip: Option<(usize, bool)>,
    columns: Option<(usize, ColumnNames)>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct WireRow {
    account: usize,
    date: String,
    description: String,
    amount: String,
    filed: Option<String>,
    category: WireCategory,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    tags: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    notes: Option<String>,
    /// How many rows like this one the phone already had.
    #[serde(default, skip_serializing_if = "is_zero")]
    seen: usize,
}
fn is_zero(n: &usize) -> bool {
    *n == 0
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "snake_case", deny_unknown_fields)]
enum WireCategory {
    Filed,
    Guess {
        category: String,
        source: String,
        confidence: Option<f64>,
    },
    Chosen(String),
    Leave,
}

fn wire<R>(plan: &PlanAction<R>) -> Result<Wire, SyncError> {
    serde_json::from_str(plan.text("batch")?).map_err(|_| SyncError::InvalidInput("invalid import"))
}

pub(super) fn row_count<R>(plan: &PlanAction<R>) -> usize {
    match plan.op {
        PlanOp::HoldingImport => holdings(plan).map_or(0, |rows| rows.len()),
        _ => wire(plan).map_or(0, |w| w.rows.len()),
    }
}

/// What each row of an import makes.
pub(super) fn entity(op: PlanOp) -> SyncEntity {
    match op {
        PlanOp::HoldingImport => SyncEntity::Holding,
        _ => SyncEntity::Transaction,
    }
}

fn holdings<R>(plan: &PlanAction<R>) -> Result<Vec<HoldingInput>, SyncError> {
    serde_json::from_str(plan.text("batch")?).map_err(|_| SyncError::InvalidInput("invalid import"))
}

pub(super) fn title<R>(plan: &PlanAction<R>) -> String {
    match plan.op {
        PlanOp::SetupImport => return "Import: setup file".into(),
        PlanOp::StatementFinish => return "Statement reconciliation".into(),
        _ => {}
    }
    let what = match plan.op {
        PlanOp::HoldingImport => "holdings",
        _ => "transactions",
    };
    format!("Import: {} {what}", row_count(plan))
}

fn outputs(entity: SyncEntity, ids: impl Iterator<Item = Result<i64, SyncError>>) -> Result<Vec<SyncOutput>, SyncError> {
    ids.enumerate()
        .map(|(slot, id)| {
            Ok(SyncOutput {
                entity,
                id: SyncRowId::new(id?)?,
                slot: slot as u32,
            })
        })
        .collect()
}

fn failed(error: ImportBatchError) -> SyncError {
    match error {
        ImportBatchError::Db(e) => SyncError::Storage(e),
        _ => SyncError::InvalidInput("the import doesn't fit"),
    }
}

impl Store {
    /// A reviewed import as a change to record on the phone.
    pub fn import_plan(&self, batch: &ImportBatch) -> Result<PlanAction<i64>, SyncError> {
        let mut accounts: Vec<i64> = Vec::new();
        let mut index = |id: i64| match accounts.iter().position(|a| *a == id) {
            Some(index) => index,
            None => {
                accounts.push(id);
                accounts.len() - 1
            }
        };
        let mut rows = Vec::with_capacity(batch.rows.len());
        // Rows alike in account, date, amount and description share one count of what is already there.
        let mut counted = BTreeMap::<(i64, String, String, String), usize>::new();
        for row in &batch.rows {
            let account = match &row.account {
                ImportAccount::Existing(id) => *id,
                ImportAccount::Named(name) => self.find_account_by_name(name)?.ok_or(SyncError::InvalidInput("an account is missing"))?,
            };
            let tx = &row.transaction;
            let alike = (account, tx.date.to_string(), tx.amount.normalize().to_string(), tx.description.clone());
            let seen = match counted.get(&alike) {
                Some(seen) => *seen,
                None => {
                    let seen = self.matching_transaction_ids(account, tx)?.len();
                    counted.insert(alike, seen);
                    seen
                }
            };
            rows.push(WireRow {
                account: index(account),
                date: tx.date.to_string(),
                description: tx.description.clone(),
                amount: tx.amount.to_string(),
                filed: tx.category.clone(),
                category: match &row.category {
                    RowCategory::AsFiled => WireCategory::Filed,
                    RowCategory::Guess {
                        category,
                        source,
                        confidence,
                    } => WireCategory::Guess {
                        category: category.clone(),
                        source: source.as_str().into(),
                        confidence: *confidence,
                    },
                    RowCategory::Chosen(category) => WireCategory::Chosen(category.clone()),
                    RowCategory::LeaveUncategorized => WireCategory::Leave,
                },
                tags: row.tags.clone(),
                notes: row.notes.clone(),
                seen,
            });
        }
        let flip = batch.sign_preference.map(|(id, flip)| (index(id), flip));
        let columns = batch.column_names.clone().map(|(id, names)| (index(id), names));
        let wire = Wire {
            rows,
            create_categories: batch.create_categories.clone(),
            remember: batch.remember.clone(),
            forget: batch.forget.clone(),
            flip,
            columns,
        };
        let mut plan = PlanAction::new(PlanOp::TransactionImport).set("batch", serde_json::to_string(&wire)?);
        for id in accounts {
            plan = plan.with(PlanRole::Account, id);
        }
        Ok(plan)
    }

    /// Imported holdings as a change to record on the phone.
    pub fn holding_import_plan(&self, account_id: i64, rows: &[HoldingInput]) -> Result<PlanAction<i64>, SyncError> {
        Ok(PlanAction::new(PlanOp::HoldingImport)
            .with(PlanRole::Account, account_id)
            .set("batch", serde_json::to_string(rows)?))
    }

    /// For each row, the transaction already here that it would repeat, if any. Only rows that have
    /// appeared since the phone looked count: one the person chose to add twice isn't asked about again.
    fn already_there(&self, wire: &Wire, accounts: &[i64]) -> Result<Vec<Option<i64>>, SyncError> {
        let mut unused = BTreeMap::<(i64, String, String, String), Vec<i64>>::new();
        let mut found = Vec::with_capacity(wire.rows.len());
        for row in &wire.rows {
            let account = account_at(accounts, row.account)?;
            let tx = transaction(row)?;
            let alike = (account, row.date.clone(), tx.amount.normalize().to_string(), row.description.clone());
            let ids = match unused.entry(alike) {
                std::collections::btree_map::Entry::Occupied(ids) => ids.into_mut(),
                std::collections::btree_map::Entry::Vacant(slot) => {
                    let mut ids = self.matching_transaction_ids(account, &tx)?;
                    ids.drain(..row.seen.min(ids.len()));
                    ids.reverse();
                    slot.insert(ids)
                }
            };
            found.push(ids.pop());
        }
        Ok(found)
    }

    /// For each imported holding, the one with that symbol the account already has.
    fn holdings_there(&self, account: i64, rows: &[HoldingInput]) -> Result<Vec<Option<i64>>, SyncError> {
        let mut query = self
            .conn
            .prepare_cached("SELECT id FROM holdings WHERE account_id=?1 AND UPPER(TRIM(symbol))=?2 ORDER BY id LIMIT 1")?;
        rows.iter()
            .map(|row| {
                let symbol = row.symbol.trim().to_uppercase();
                Ok(query.query_row(rusqlite::params![account, symbol], |r| r.get(0)).optional()?)
            })
            .collect()
    }

    pub(super) fn import_already_there(&self, plan: &PlanAction<i64>) -> Result<u32, SyncError> {
        match plan.op {
            PlanOp::SetupImport => return self.setup_already_there(plan),
            PlanOp::StatementFinish => return self.statement_already_there(plan),
            _ => {}
        }
        let there = match plan.op {
            PlanOp::HoldingImport => self.holdings_there(plan.reference(PlanRole::Account)?, &holdings(plan)?)?,
            _ => self.already_there(&wire(plan)?, &accounts_of(plan))?,
        };
        Ok(there.iter().flatten().count() as u32)
    }

    /// Writes the import. With `skip`, rows already here are left alone and stand in for the
    /// phone's, so a later change to one of them lands on the row the computer has.
    pub(super) fn execute_import(&self, plan: &PlanAction<i64>, skip: bool, now: chrono::NaiveDateTime) -> Result<Vec<SyncOutput>, SyncError> {
        match plan.op {
            PlanOp::HoldingImport => return self.execute_holding_import(plan, skip, now),
            PlanOp::SetupImport => return self.execute_setup(plan, skip),
            PlanOp::StatementFinish => return self.execute_statement(plan, now),
            _ => {}
        }
        let wire = wire(plan)?;
        let accounts = accounts_of(plan);
        let there = if skip {
            self.already_there(&wire, &accounts)?
        } else {
            vec![None; wire.rows.len()]
        };
        let mut batch = ImportBatch {
            create_categories: wire.create_categories.clone(),
            remember: wire.remember.clone(),
            forget: wire.forget.clone(),
            ..ImportBatch::default()
        };
        if let Some((index, flip)) = wire.flip {
            batch.sign_preference = Some((account_at(&accounts, index)?, flip));
        }
        if let Some((index, names)) = &wire.columns {
            batch.column_names = Some((account_at(&accounts, *index)?, names.clone()));
        }
        for (row, there) in wire.rows.iter().zip(&there) {
            if there.is_some() {
                continue;
            }
            let category = match &row.category {
                WireCategory::Filed => RowCategory::AsFiled,
                WireCategory::Guess {
                    category,
                    source,
                    confidence,
                } => RowCategory::Guess {
                    category: category.clone(),
                    source: match source.as_str() {
                        "rule" => CategorySource::Rule,
                        "classifier" => CategorySource::Classifier,
                        "user" => CategorySource::User,
                        _ => return Err(SyncError::InvalidInput("invalid category source")),
                    },
                    confidence: *confidence,
                },
                WireCategory::Chosen(category) => RowCategory::Chosen(category.clone()),
                WireCategory::Leave => RowCategory::LeaveUncategorized,
            };
            batch.rows.push(ImportBatchRow {
                account: ImportAccount::Existing(account_at(&accounts, row.account)?),
                transaction: transaction(row)?,
                tags: row.tags.clone(),
                notes: row.notes.clone(),
                category,
            });
        }
        let mut added = self.write_import_batch(&batch).map_err(failed)?.inserted_ids.into_iter();
        self.note_followup("link", 0)?;
        let ids = there
            .into_iter()
            .map(|there| there.or_else(|| added.next()).ok_or(SyncError::InvalidInput("a row wasn't added")));
        outputs(SyncEntity::Transaction, ids)
    }

    fn execute_holding_import(&self, plan: &PlanAction<i64>, skip: bool, now: chrono::NaiveDateTime) -> Result<Vec<SyncOutput>, SyncError> {
        let account = plan.reference(PlanRole::Account)?;
        let rows = holdings(plan)?;
        let there = if skip {
            self.holdings_there(account, &rows)?
        } else {
            vec![None; rows.len()]
        };
        let new: Vec<_> = rows
            .iter()
            .zip(&there)
            .filter(|(_, there)| there.is_none())
            .map(|(row, _)| row.clone())
            .collect();
        let added = if new.is_empty() {
            Vec::new()
        } else {
            self.import_holdings(account, &new, now.date())
                .map_err(|_| SyncError::InvalidInput("the holdings don't fit"))?
        };
        let mut added = added.into_iter();
        let ids = there
            .into_iter()
            .map(|there| there.or_else(|| added.next()).ok_or(SyncError::InvalidInput("a row wasn't added")));
        outputs(SyncEntity::Holding, ids)
    }

    /// The choose screen's one line for a held import.
    pub(super) fn import_rows(&self, plan: &PlanAction<i64>) -> Vec<SyncConflictRow> {
        if plan.op == PlanOp::StatementFinish {
            return vec![SyncConflictRow {
                label: "Reconciliation".into(),
                phone: "Reconcile".into(),
                computer: "Not reconciled".into(),
                money: false,
            }];
        }
        if plan.op == PlanOp::SetupImport {
            return vec![SyncConflictRow {
                label: "Setup file".into(),
                phone: "Add everything".into(),
                computer: "Add only what isn't there yet".into(),
                money: false,
            }];
        }
        let total = row_count(plan) as u32;
        let there = self.import_already_there(plan).unwrap_or(0);
        let computer = if there == 0 {
            "Not added".to_string()
        } else {
            format!("Add only the {} not there yet", total - there)
        };
        let label = match plan.op {
            PlanOp::HoldingImport => "Holdings",
            _ => "Transactions",
        };
        vec![SyncConflictRow {
            label: label.into(),
            phone: format!("Add all {total}"),
            computer,
            money: false,
        }]
    }
}

fn accounts_of(plan: &PlanAction<i64>) -> Vec<i64> {
    plan.refs.iter().map(|(_, id)| *id).collect()
}
fn account_at(accounts: &[i64], index: usize) -> Result<i64, SyncError> {
    accounts.get(index).copied().ok_or(SyncError::InvalidInput("a reference is missing"))
}
fn transaction(row: &WireRow) -> Result<Transaction, SyncError> {
    Ok(Transaction {
        date: validation::date(&row.date)?,
        description: row.description.clone(),
        amount: validation::money(&row.amount)?,
        category: row.filed.clone(),
    })
}
