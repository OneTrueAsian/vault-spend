//! A statement reconciled on the phone. The reviewed matches, rows and share changes travel, and the
//! computer finishes them with the same checks it uses itself: it either reconciles or changes nothing.
use super::*;
use crate::models::Transaction;
use crate::statement::Period;
use crate::statement::layout::StatementLayout;
use crate::store::{HoldingChange, ReconcileSource, StatementFinish, StatementFinishError};
use rusqlite::{OptionalExtension, params};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};

/// Matched transactions and changed holdings are positions among the change's references.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Wire {
    start: String,
    end: String,
    statement_start: Option<Decimal>,
    statement_end: Option<Decimal>,
    ending_value: Option<Decimal>,
    pdf: bool,
    add: Vec<Row>,
    add_principal: Vec<Option<Decimal>>,
    matched_principal: Vec<Option<Decimal>>,
    holdings: Vec<Change>,
    statement_shares: Option<Vec<(String, Decimal)>>,
    /// The name of the saved layout this updates, its new name, and the layout.
    layout: Option<(Option<String>, String, StatementLayout)>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Row {
    date: String,
    description: String,
    amount: Decimal,
    category: Option<String>,
}
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "snake_case", deny_unknown_fields)]
enum Change {
    SetShares(Decimal),
    Add {
        symbol: String,
        name: String,
        shares: Decimal,
        price: Decimal,
        cost: Decimal,
    },
    Remove,
}

fn wire<R>(plan: &PlanAction<R>) -> Result<Wire, SyncError> {
    serde_json::from_str(plan.text("batch")?).map_err(|_| SyncError::InvalidInput("invalid reconciliation"))
}

/// The transactions it adds, then the holdings.
pub(super) fn shape<R>(plan: &PlanAction<R>) -> Vec<(SyncEntity, u32)> {
    let Ok(wire) = wire(plan) else {
        return Vec::new();
    };
    let holdings = wire.holdings.iter().filter(|c| matches!(c, Change::Add { .. })).count();
    [(SyncEntity::Transaction, wire.add.len()), (SyncEntity::Holding, holdings)]
        .into_iter()
        .flat_map(|(entity, count)| (0..count).map(move |slot| (entity, slot as u32)))
        .collect()
}

fn added(wire: &Wire) -> Result<Vec<Transaction>, SyncError> {
    wire.add
        .iter()
        .map(|row| {
            Ok(Transaction {
                date: validation::date(&row.date)?,
                description: row.description.clone(),
                amount: row.amount,
                category: row.category.clone(),
            })
        })
        .collect()
}

fn matched(plan: &PlanAction<i64>) -> Vec<i64> {
    plan.refs
        .iter()
        .filter(|(role, _)| *role == PlanRole::Transaction)
        .map(|(_, id)| *id)
        .collect()
}

fn failed(error: StatementFinishError) -> SyncError {
    match error {
        StatementFinishError::Db(e) => SyncError::Storage(e),
        other => SyncError::Refused(other.to_string()),
    }
}

impl Store {
    /// A finished statement review as a change to record on the phone.
    pub fn statement_plan(&self, finish: &StatementFinish) -> Result<PlanAction<i64>, SyncError> {
        let mut plan = PlanAction::new(PlanOp::StatementFinish).with(PlanRole::Account, finish.account_id);
        for id in &finish.matched {
            plan = plan.with(PlanRole::Transaction, *id);
        }
        let mut holdings = Vec::with_capacity(finish.holdings.len());
        for change in &finish.holdings {
            holdings.push(match change {
                HoldingChange::SetShares { holding_id, shares } => {
                    plan = plan.with(PlanRole::Holding, *holding_id);
                    Change::SetShares(*shares)
                }
                HoldingChange::Add {
                    symbol,
                    name,
                    shares,
                    price,
                    cost_basis,
                } => Change::Add {
                    symbol: symbol.clone(),
                    name: name.clone(),
                    shares: *shares,
                    price: *price,
                    cost: *cost_basis,
                },
                HoldingChange::Remove { holding_id } => {
                    plan = plan.with(PlanRole::Holding, *holding_id);
                    Change::Remove
                }
            });
        }
        let layout = match &finish.layout {
            Some((id, name, layout)) => {
                let updates = match id {
                    Some(id) => self
                        .conn
                        .query_row("SELECT name FROM statement_layouts WHERE id=?1", [id], |r| r.get(0))
                        .optional()?,
                    None => None,
                };
                Some((updates, name.clone(), layout.clone()))
            }
            None => None,
        };
        let wire = Wire {
            start: finish.period.start.to_string(),
            end: finish.period.end.to_string(),
            statement_start: finish.statement_start,
            statement_end: finish.statement_end,
            ending_value: finish.ending_value,
            pdf: finish.source == ReconcileSource::StatementPdf,
            add: finish
                .add
                .iter()
                .map(|tx| Row {
                    date: tx.date.to_string(),
                    description: tx.description.clone(),
                    amount: tx.amount,
                    category: tx.category.clone(),
                })
                .collect(),
            add_principal: finish.add_principal.clone(),
            matched_principal: finish.matched_principal.clone(),
            holdings,
            statement_shares: finish.statement_shares.clone(),
            layout,
        };
        Ok(plan.set("batch", serde_json::to_string(&wire)?))
    }

    /// The account's newest reconciliation.
    pub fn latest_reconciliation(&self, account_id: i64) -> rusqlite::Result<Option<i64>> {
        self.conn
            .query_row("SELECT MAX(id) FROM reconciliations WHERE account_id=?1", [account_id], |r| r.get(0))
    }

    /// How many of the rows it adds are in the account by now.
    pub(super) fn statement_already_there(&self, plan: &PlanAction<i64>) -> Result<u32, SyncError> {
        let account = plan.reference(PlanRole::Account)?;
        let settled = matched(plan);
        let mut count = 0;
        for tx in added(&wire(plan)?)? {
            let ids = self.matching_transaction_ids(account, &tx)?;
            count += u32::from(ids.iter().any(|id| !settled.contains(id)));
        }
        Ok(count)
    }

    pub(super) fn execute_statement(&self, plan: &PlanAction<i64>, now: chrono::NaiveDateTime) -> Result<Vec<SyncOutput>, SyncError> {
        let wire = wire(plan)?;
        let mut held = plan.refs.iter().filter(|(role, _)| *role == PlanRole::Holding).map(|(_, id)| *id);
        let mut next = || held.next().ok_or(SyncError::InvalidInput("a reference is missing"));
        let mut holdings = Vec::with_capacity(wire.holdings.len());
        for change in &wire.holdings {
            holdings.push(match change {
                Change::SetShares(shares) => HoldingChange::SetShares {
                    holding_id: next()?,
                    shares: *shares,
                },
                Change::Add {
                    symbol,
                    name,
                    shares,
                    price,
                    cost,
                } => HoldingChange::Add {
                    symbol: symbol.clone(),
                    name: name.clone(),
                    shares: *shares,
                    price: *price,
                    cost_basis: *cost,
                },
                Change::Remove => HoldingChange::Remove { holding_id: next()? },
            });
        }
        let layout = match &wire.layout {
            Some((updates, name, layout)) => {
                let id = match updates {
                    Some(old) => self
                        .conn
                        .query_row("SELECT id FROM statement_layouts WHERE name=?1", [old], |r| r.get(0))
                        .optional()?,
                    None => None,
                };
                Some((id, name.clone(), layout.clone()))
            }
            None => None,
        };
        let account_id = plan.reference(PlanRole::Account)?;
        let finish = StatementFinish {
            account_id,
            period: Period {
                start: validation::date(&wire.start)?,
                end: validation::date(&wire.end)?,
            },
            statement_start: wire.statement_start,
            statement_end: wire.statement_end,
            ending_value: wire.ending_value,
            source: if wire.pdf {
                ReconcileSource::StatementPdf
            } else {
                ReconcileSource::StatementDownload
            },
            matched: matched(plan),
            add: added(&wire)?,
            add_principal: wire.add_principal.clone(),
            matched_principal: wire.matched_principal.clone(),
            holdings,
            statement_shares: wire.statement_shares.clone(),
            layout,
        };
        let last_holding: i64 = self.conn.query_row("SELECT COALESCE(MAX(id),0) FROM holdings", [], |r| r.get(0))?;
        let done = self.finish_statement_reconciliation(&finish, now).map_err(failed)?;

        let ids = |sql: &str, after: i64| -> Result<Vec<i64>, SyncError> {
            let mut query = self.conn.prepare(sql)?;
            let found = query.query_map(params![after], |r| r.get(0))?.collect::<rusqlite::Result<_>>()?;
            Ok(found)
        };
        let new_rows = ids(
            "SELECT id FROM transactions WHERE reconciliation_id=?1 ORDER BY id",
            done.reconciliation_id,
        )?
        .into_iter()
        .filter(|id| !finish.matched.contains(id))
        .map(|id| (SyncEntity::Transaction, id));
        let new_holdings = ids("SELECT id FROM holdings WHERE id>?1 ORDER BY id", last_holding)?
            .into_iter()
            .map(|id| (SyncEntity::Holding, id));
        let mut outputs = Vec::new();
        let mut slots = std::collections::BTreeMap::<SyncEntity, u32>::new();
        for (entity, id) in new_rows.chain(new_holdings) {
            let slot = slots.entry(entity).or_default();
            outputs.push(SyncOutput {
                entity,
                id: SyncRowId::new(id)?,
                slot: *slot,
            });
            *slot += 1;
        }
        Ok(outputs)
    }
}
