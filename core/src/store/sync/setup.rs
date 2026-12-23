//! A setup file imported on the phone. The reviewed rows travel; accounts, goals and holdings the file
//! makes are matched to the computer's by name, so later changes to them land.
use super::*;
use crate::setup_import::{AccountRow, BucketRow, BudgetRow, CategoryRow, HoldingRow, SetupImportResult};
use crate::store::SetupImportOutcome;
use rusqlite::{OptionalExtension, params};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Wire {
    period: String,
    accounts: Vec<Account>,
    categories: Vec<String>,
    budgets: Vec<Budget>,
    buckets: Vec<Bucket>,
    holdings: Vec<Holding>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Account {
    name: String,
    kind: String,
    balance: Option<Decimal>,
    institution: Option<String>,
    mask: Option<String>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Budget {
    category: String,
    group: String,
    amount: Decimal,
    period: String,
    /// The amount and group the phone had before, if it had this budget.
    was: Option<(Decimal, String)>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Bucket {
    name: String,
    target: Option<Decimal>,
    date: Option<String>,
    account: Option<String>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Holding {
    account: String,
    symbol: String,
    name: Option<String>,
    shares: Decimal,
    price: Decimal,
    cost: Decimal,
    asset_class: Option<String>,
}

/// What is on this database that the file would repeat or overwrite.
struct There {
    accounts: usize,
    buckets: usize,
    holdings: Vec<Option<i64>>,
    /// Which budgets were changed here since the phone looked.
    budgets: Vec<bool>,
}
impl There {
    fn count(&self) -> u32 {
        (self.accounts + self.buckets + self.holdings.iter().flatten().count() + self.budgets.iter().filter(|b| **b).count()) as u32
    }
}

fn wire<R>(plan: &PlanAction<R>) -> Result<Wire, SyncError> {
    serde_json::from_str(plan.text("batch")?).map_err(|_| SyncError::InvalidInput("invalid import"))
}

/// The rows later changes can refer to, in the order their numbers are given out.
pub(super) fn shape<R>(plan: &PlanAction<R>) -> Vec<(SyncEntity, u32)> {
    let Ok(wire) = wire(plan) else {
        return Vec::new();
    };
    [
        (SyncEntity::Account, wire.accounts.len()),
        (SyncEntity::Goal, wire.buckets.len()),
        (SyncEntity::Holding, wire.holdings.len()),
    ]
    .into_iter()
    .flat_map(|(entity, count)| (0..count).map(move |slot| (entity, slot as u32)))
    .collect()
}

impl Store {
    /// A reviewed setup file as a change to record on the phone, with what it will do there.
    pub fn setup_import_plan(&self, data: &SetupImportResult, period: &str) -> Result<(PlanAction<i64>, SetupImportOutcome), SyncError> {
        // Tried and undone, so the screen can say what was added and what was left out.
        let mut outcome = SetupImportOutcome::default();
        let tried: Result<(), SyncError> = self.sync_unit(|| {
            outcome = self.apply_setup_import(data, period)?;
            Err(SyncError::DryRun)
        });
        match tried {
            Ok(()) | Err(SyncError::DryRun) => {}
            Err(error) => return Err(error),
        }
        // Only the rows that will make something travel.
        let mut names = HashSet::new();
        let mut accounts = Vec::new();
        for row in &data.accounts {
            if self.find_account_by_name(&row.name)?.is_none() && names.insert(row.name.to_lowercase()) {
                accounts.push(Account {
                    name: row.name.clone(),
                    kind: row.account_type.clone(),
                    balance: row.starting_balance,
                    institution: row.institution.clone(),
                    mask: row.mask.clone(),
                });
            }
        }
        let mut goals = HashSet::new();
        let mut buckets = Vec::new();
        for row in &data.buckets {
            if self.goal_named(&row.name)?.is_none() && goals.insert(row.name.to_lowercase()) {
                buckets.push(Bucket {
                    name: row.name.clone(),
                    target: row.target_amount,
                    date: row.target_date.map(|d| d.to_string()),
                    account: row.linked_account_name.clone(),
                });
            }
        }
        let mut holdings = Vec::new();
        for row in &data.holdings {
            let known = self.find_account_by_name(&row.account_name)?.is_some() || names.contains(&row.account_name.to_lowercase());
            if known && row.shares > Decimal::ZERO && row.price > Decimal::ZERO && row.cost_basis >= Decimal::ZERO {
                holdings.push(Holding {
                    account: row.account_name.clone(),
                    symbol: row.symbol.clone(),
                    name: row.name.clone(),
                    shares: row.shares,
                    price: row.price,
                    cost: row.cost_basis,
                    asset_class: row.asset_class.clone(),
                });
            }
        }
        let mut budgets = Vec::new();
        for row in &data.budgets {
            let period = row.period.clone().unwrap_or_else(|| period.to_string());
            budgets.push(Budget {
                was: self.budget_for(&row.category, &period)?,
                category: row.category.clone(),
                group: row.budget_group.clone(),
                amount: row.monthly_amount,
                period,
            });
        }
        let wire = Wire {
            period: period.to_string(),
            accounts,
            categories: data.categories.iter().map(|c| c.name.clone()).collect(),
            budgets,
            buckets,
            holdings,
        };
        let plan = PlanAction::new(PlanOp::SetupImport).set("batch", serde_json::to_string(&wire)?);
        Ok((plan, outcome))
    }

    fn goal_named(&self, name: &str) -> Result<Option<i64>, SyncError> {
        Ok(self
            .conn
            .query_row("SELECT id FROM buckets WHERE name=?1 COLLATE NOCASE", [name], |r| r.get(0))
            .optional()?)
    }
    fn budget_for(&self, category: &str, period: &str) -> Result<Option<(Decimal, String)>, SyncError> {
        let found: Option<(String, String)> = self
            .conn
            .query_row(
                "SELECT monthly_amount, budget_group FROM budgets WHERE category=?1 AND period=?2",
                params![category, period],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        found
            .map(|(amount, group)| Ok((validation::money(&amount)?.normalize(), group)))
            .transpose()
    }
    fn holding_of(&self, account: i64, symbol: &str) -> Result<Option<i64>, SyncError> {
        Ok(self
            .conn
            .query_row(
                "SELECT id FROM holdings WHERE account_id=?1 AND UPPER(TRIM(symbol))=?2 ORDER BY id LIMIT 1",
                params![account, symbol.trim().to_uppercase()],
                |r| r.get(0),
            )
            .optional()?)
    }

    fn setup_there(&self, wire: &Wire) -> Result<There, SyncError> {
        let mut there = There {
            accounts: 0,
            buckets: 0,
            holdings: Vec::new(),
            budgets: Vec::new(),
        };
        for row in &wire.accounts {
            there.accounts += usize::from(self.find_account_by_name(&row.name)?.is_some());
        }
        for row in &wire.buckets {
            there.buckets += usize::from(self.goal_named(&row.name)?.is_some());
        }
        for row in &wire.holdings {
            there.holdings.push(match self.find_account_by_name(&row.account)? {
                Some(account) => self.holding_of(account, &row.symbol)?,
                None => None,
            });
        }
        for row in &wire.budgets {
            let now = self.budget_for(&row.category, &row.period)?;
            let was = row.was.as_ref().map(|(amount, group)| (amount.normalize(), group.clone()));
            let wanted = Some((row.amount.normalize(), row.group.clone()));
            there.budgets.push(now != was && now != wanted);
        }
        Ok(there)
    }

    pub(super) fn setup_already_there(&self, plan: &PlanAction<i64>) -> Result<u32, SyncError> {
        Ok(self.setup_there(&wire(plan)?)?.count())
    }

    /// Writes the file's rows. With `skip`, what is here already is left as it is.
    pub(super) fn execute_setup(&self, plan: &PlanAction<i64>, skip: bool) -> Result<Vec<SyncOutput>, SyncError> {
        let wire = wire(plan)?;
        for budget in &wire.budgets {
            validation::budget_line(&budget.group, &budget.period)?;
        }
        let there = skip.then(|| self.setup_there(&wire)).transpose()?;
        let data = SetupImportResult {
            accounts: wire
                .accounts
                .iter()
                .map(|a| {
                    // The type was checked when the file was read; a change that names another is refused.
                    crate::models::AccountType::parse(&a.kind).ok_or(SyncError::InvalidInput("unknown account type"))?;
                    Ok(AccountRow {
                        name: a.name.clone(),
                        account_type: a.kind.clone(),
                        starting_balance: a.balance,
                        institution: a.institution.clone(),
                        mask: a.mask.clone(),
                    })
                })
                .collect::<Result<_, SyncError>>()?,
            categories: wire.categories.iter().map(|name| CategoryRow { name: name.clone() }).collect(),
            budgets: wire
                .budgets
                .iter()
                .enumerate()
                .filter(|(i, _)| !there.as_ref().is_some_and(|t| t.budgets[*i]))
                .map(|(_, b)| BudgetRow {
                    category: b.category.clone(),
                    budget_group: b.group.clone(),
                    monthly_amount: b.amount,
                    period: Some(b.period.clone()),
                })
                .collect(),
            buckets: wire
                .buckets
                .iter()
                .map(|b| {
                    Ok(BucketRow {
                        name: b.name.clone(),
                        target_amount: b.target,
                        target_date: b.date.as_deref().map(validation::date).transpose()?,
                        linked_account_name: b.account.clone(),
                    })
                })
                .collect::<Result<_, SyncError>>()?,
            // Added below, one at a time, to learn each one's number.
            holdings: Vec::<HoldingRow>::new(),
            errors: Vec::new(),
        };
        self.apply_setup_import(&data, &wire.period)?;

        let missing = || SyncError::InvalidInput("a row wasn't added");
        let output = |entity, slot: usize, id: i64| {
            Ok::<_, SyncError>(SyncOutput {
                entity,
                id: SyncRowId::new(id)?,
                slot: slot as u32,
            })
        };
        let mut outputs = Vec::new();
        for (slot, row) in wire.accounts.iter().enumerate() {
            let id = self.find_account_by_name(&row.name)?.ok_or_else(missing)?;
            outputs.push(output(SyncEntity::Account, slot, id)?);
        }
        for (slot, row) in wire.buckets.iter().enumerate() {
            let id = self.goal_named(&row.name)?.ok_or_else(missing)?;
            outputs.push(output(SyncEntity::Goal, slot, id)?);
        }
        for (slot, row) in wire.holdings.iter().enumerate() {
            let id = match there.as_ref().and_then(|t| t.holdings[slot]) {
                Some(id) => id,
                None => {
                    let account = self.find_account_by_name(&row.account)?.ok_or_else(missing)?;
                    self.create_holding(
                        account,
                        &row.symbol,
                        row.name.as_deref().unwrap_or(&row.symbol),
                        row.shares,
                        row.price,
                        row.cost,
                        row.asset_class.as_deref(),
                    )?
                }
            };
            outputs.push(output(SyncEntity::Holding, slot, id)?);
        }
        Ok(outputs)
    }
}
