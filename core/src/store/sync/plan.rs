//! Planning changes (accounts, goals, budgets, categories, bills, transfers, debt payments).
//! One closed list of operations; each names its references and values.
use super::validation;
use super::*;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PlanOp {
    AccountCreate,
    AccountType,
    AccountDetails,
    AccountStartingBalance,
    AccountBalanceOverride,
    AccountIcon,
    AccountRate,
    AccountHidden,
    AccountDebtPayoff,
    AccountMember,
    AccountDelete,
    GoalCreate,
    GoalDetails,
    GoalRename,
    GoalMember,
    GoalTracksAccount,
    GoalContribution,
    GoalDelete,
    BudgetSet,
    BudgetCap,
    BudgetRollover,
    BudgetDelete,
    MonthReviewed,
    CategoryCreate,
    CategoryIcon,
    CategoryRename,
    CategoryDelete,
    BillCreate,
    BillUpdate,
    BillMember,
    BillStatus,
    BillDetails,
    BillDelete,
    BillDismissPrice,
    BillDismissCandidate,
    TransferLink,
    TransferUnlink,
    TransferDismiss,
    TransferRestore,
    TransferReviewed,
    DebtApply,
    DebtUnapply,
    MemberCreate,
    MemberRename,
    MemberDelete,
    AssetCreate,
    AssetValue,
    AssetMember,
    AssetDelete,
    HoldingCreate,
    HoldingPrice,
    HoldingDelete,
    InvestmentPlan,
    AllocationTarget,
    Setting,
    RuleSave,
    RuleDelete,
    /// The rule a category chosen for one transaction teaches.
    RuleTeach,
    /// "Categorize uncategorized": the computer does the guessing.
    Categorize,
    SignsFlip,
    AccountMove,
    AnomalyDismiss,
    ComparisonSave,
    /// A reviewed file import: the settled rows, never the file.
    TransactionImport,
    HoldingImport,
    SetupImport,
}

/// What a reference in a planning change points at.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PlanRole {
    Account,
    Member,
    Goal,
    Bill,
    Transaction,
    /// The other side of a transfer.
    Second,
    DebtAccount,
    Asset,
    Holding,
    /// An account whose balance the person confirmed for a move, in the order of the `balance.N` values.
    Balance,
}
impl PlanRole {
    pub(super) fn entity(self) -> SyncEntity {
        match self {
            Self::Account | Self::DebtAccount | Self::Balance => SyncEntity::Account,
            Self::Asset => SyncEntity::Asset,
            Self::Holding => SyncEntity::Holding,
            Self::Member => SyncEntity::Member,
            Self::Goal => SyncEntity::Goal,
            Self::Bill => SyncEntity::Bill,
            Self::Transaction | Self::Second => SyncEntity::Transaction,
        }
    }
}

/// A value that is absent means "none". Amounts and dates are written as text.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, bound(deserialize = "R: Deserialize<'de>"))]
pub struct PlanAction<R> {
    pub op: PlanOp,
    #[serde(default)]
    pub refs: Vec<(PlanRole, R)>,
    #[serde(default)]
    pub values: BTreeMap<String, String>,
}
impl PlanOp {
    /// A file import: one change that adds many rows.
    pub(super) fn is_import(self) -> bool {
        matches!(self, Self::TransactionImport | Self::HoldingImport | Self::SetupImport)
    }
}
impl<R> PlanAction<R> {
    pub fn new(op: PlanOp) -> Self {
        Self {
            op,
            refs: Vec::new(),
            values: BTreeMap::new(),
        }
    }
    pub fn with(mut self, role: PlanRole, reference: R) -> Self {
        self.refs.push((role, reference));
        self
    }
    pub fn set(mut self, key: &str, value: impl ToString) -> Self {
        self.values.insert(key.into(), value.to_string());
        self
    }
    pub fn maybe(self, key: &str, value: Option<impl ToString>) -> Self {
        match value {
            Some(value) => self.set(key, value),
            None => self,
        }
    }
    pub(super) fn creates(&self) -> Option<SyncEntity> {
        match self.op {
            PlanOp::AccountCreate => Some(SyncEntity::Account),
            PlanOp::GoalCreate => Some(SyncEntity::Goal),
            PlanOp::BillCreate => Some(SyncEntity::Bill),
            PlanOp::DebtApply => Some(SyncEntity::Transaction),
            PlanOp::MemberCreate => Some(SyncEntity::Member),
            PlanOp::AssetCreate => Some(SyncEntity::Asset),
            PlanOp::HoldingCreate => Some(SyncEntity::Holding),
            _ => None,
        }
    }
}

/// The overwritten values as they are now, in words.
pub(super) type PlanState = BTreeMap<String, String>;

fn yes_no_sql(column: &str, label: &str) -> String {
    format!("CASE WHEN COALESCE({column},0)=0 THEN 'No' ELSE 'Yes' END AS \"{label}\"")
}
const SAVED_BALANCES: &str = "COALESCE((SELECT GROUP_CONCAT(reset_date||' '||balance, ', ') FROM (SELECT * FROM balance_resets WHERE account_id=accounts.id ORDER BY reset_date,id)),'None') AS \"Saved balances\"";
const PERSON: &str = "(SELECT name FROM family_members WHERE id=member_id) AS \"Person\"";

impl<R> PlanAction<R> {
    pub(super) fn text(&self, key: &str) -> Result<&str, SyncError> {
        self.values
            .get(key)
            .map(String::as_str)
            .ok_or(SyncError::InvalidInput("a value is missing"))
    }
    pub(super) fn optional(&self, key: &str) -> Option<&str> {
        self.values.get(key).map(String::as_str).filter(|v| !v.is_empty())
    }
    pub(super) fn parsed<T: std::str::FromStr>(&self, key: &str) -> Result<T, SyncError> {
        self.text(key)?.parse().map_err(|_| SyncError::InvalidInput("a value is invalid"))
    }
    pub(super) fn parsed_optional<T: std::str::FromStr>(&self, key: &str) -> Result<Option<T>, SyncError> {
        self.optional(key)
            .map(|v| v.parse().map_err(|_| SyncError::InvalidInput("a value is invalid")))
            .transpose()
    }
}
impl PlanAction<i64> {
    pub(super) fn optional_ref(&self, role: PlanRole) -> Option<i64> {
        self.refs.iter().find(|(r, _)| *r == role).map(|(_, id)| *id)
    }
    pub(super) fn reference(&self, role: PlanRole) -> Result<i64, SyncError> {
        self.optional_ref(role).ok_or(SyncError::InvalidInput("a reference is missing"))
    }
    fn pairs(&self) -> Result<Vec<(i64, i64)>, SyncError> {
        let side = |role| self.refs.iter().filter(move |(r, _)| *r == role).map(|(_, id)| *id);
        let pairs: Vec<_> = side(PlanRole::Transaction).zip(side(PlanRole::Second)).collect();
        if pairs.is_empty() || pairs.len() * 2 != self.refs.len() {
            return Err(SyncError::InvalidInput("transfer pairs are incomplete"));
        }
        Ok(pairs)
    }
}

impl Store {
    /// The first row of a query as column name to text; empty when there is no row.
    pub(super) fn plan_row(&self, sql: &str, params: &[&dyn rusqlite::ToSql]) -> Result<PlanState, SyncError> {
        let mut query = self.conn.prepare(sql)?;
        let names: Vec<String> = query.column_names().map(str::to_owned).collect();
        let mut rows = query.query(params)?;
        let mut state = PlanState::new();
        if let Some(row) = rows.next()? {
            for (index, name) in names.into_iter().enumerate() {
                use rusqlite::types::Value;
                let value = match row.get::<_, Value>(index)? {
                    Value::Null => "None".into(),
                    Value::Integer(v) => v.to_string(),
                    Value::Real(v) => v.to_string(),
                    Value::Text(v) => v,
                    Value::Blob(_) => "".into(),
                };
                state.insert(name, value);
            }
        }
        Ok(state)
    }

    /// What this change would overwrite, or `None` for one that only adds something new.
    /// Keys starting with `_` name the item and aren't compared.
    pub(super) fn plan_state(&self, plan: &PlanAction<i64>) -> Result<Option<PlanState>, SyncError> {
        use PlanOp as Op;
        let item = |role: PlanRole, columns: String| -> Result<Option<PlanState>, SyncError> {
            let id = plan.reference(role)?;
            let name = if role == PlanRole::Bill { "merchant" } else { "name" };
            let sql = format!("SELECT {name} AS _name, {columns} FROM {0} WHERE {0}.id=?1", role.entity().table());
            let state = self.plan_row(&sql, &[&id])?;
            if state.is_empty() {
                return Err(SyncError::Held(SyncHold::MissingReference {
                    entity: role.entity(),
                    id: SyncRowId::new(id)?,
                }));
            }
            Ok(Some(state))
        };
        let account = |columns: &str| item(PlanRole::Account, columns.into());
        let budget = |columns: &str| -> Result<Option<PlanState>, SyncError> {
            let sql = format!("SELECT category AS _name, {columns} FROM budgets WHERE category=?1 AND period=?2");
            Ok(Some(self.plan_row(&sql, &[&plan.text("category")?, &plan.text("period")?])?))
        };
        match plan.op {
            Op::AccountCreate
            | Op::GoalCreate
            | Op::GoalContribution
            | Op::MonthReviewed
            | Op::CategoryCreate
            | Op::BillCreate
            | Op::BillDismissPrice
            | Op::BillDismissCandidate
            | Op::TransferDismiss
            | Op::TransferRestore
            | Op::TransferReviewed => Ok(None),
            Op::AccountType => account("account_type AS \"Type\""),
            Op::AccountDetails => account("institution AS \"Institution\", mask AS \"Last digits\""),
            Op::AccountStartingBalance => account(&format!("starting_balance AS \"Starting balance\", {SAVED_BALANCES}")),
            Op::AccountBalanceOverride => account(SAVED_BALANCES),
            Op::AccountIcon => account("icon_key AS \"Icon\""),
            Op::AccountRate => account("interest_rate AS \"Interest rate\""),
            Op::AccountHidden => account(&yes_no_sql("hidden", "Hidden")),
            Op::AccountDebtPayoff => account(&yes_no_sql("excluded_from_debt_payoff", "Left out of payoff")),
            Op::AccountMember => account(PERSON),
            Op::AccountDelete => account(
                "account_type AS \"Type\", starting_balance AS \"Starting balance\",
                 (SELECT COUNT(*) FROM transactions WHERE account_id=accounts.id) AS \"Transactions\",
                 (SELECT COALESCE(ROUND(SUM(CAST(amount AS REAL)),2),0) FROM transactions WHERE account_id=accounts.id AND deleted_at IS NULL) AS \"Total\",
                 (SELECT COUNT(*) FROM holdings WHERE account_id=accounts.id) AS \"Holdings\"",
            ),
            Op::GoalDetails => item(
                PlanRole::Goal,
                "target_amount AS \"Target\", target_date AS \"Target date\",
                 (SELECT name FROM accounts WHERE id=buckets.account_id) AS \"Account\",
                 sinking_amount AS \"Monthly amount\", color AS \"Color\", icon_key AS \"Icon\""
                    .into(),
            ),
            Op::GoalRename => item(PlanRole::Goal, "name AS \"Name\"".into()),
            Op::GoalMember => item(PlanRole::Goal, PERSON.into()),
            Op::GoalTracksAccount => item(PlanRole::Goal, yes_no_sql("tracks_account", "Follows account balance")),
            Op::GoalDelete => item(
                PlanRole::Goal,
                "target_amount AS \"Target\",
                 (SELECT COUNT(*) FROM bucket_contributions WHERE bucket_id=buckets.id) AS \"Contributions\""
                    .into(),
            ),
            Op::BudgetSet => budget("monthly_amount AS \"Amount\", budget_group AS \"Group\""),
            Op::BudgetCap => budget(&yes_no_sql("cap_enabled", "Cap")),
            Op::BudgetRollover => budget(&yes_no_sql("rollover_enabled", "Rollover")),
            Op::BudgetDelete => budget("monthly_amount AS \"Amount\", budget_group AS \"Group\""),
            Op::CategoryIcon => Ok(Some(self.plan_row(
                "SELECT name AS _name, icon_key AS \"Icon\" FROM categories WHERE name=?1",
                &[&plan.text("name")?],
            )?)),
            Op::CategoryRename | Op::CategoryDelete => Ok(Some(self.plan_row(
                "SELECT name AS _name, name AS \"Name\",
                 (SELECT COUNT(*) FROM transactions WHERE category=categories.name AND deleted_at IS NULL) AS \"Transactions\"
                 FROM categories WHERE name=?1",
                &[&plan.text("name")?],
            )?)),
            Op::BillUpdate => item(
                PlanRole::Bill,
                "merchant AS \"Name\", category AS \"Category\", amount AS \"Amount\", cadence AS \"How often\",
                 anchor_date AS \"Next date\", (SELECT name FROM accounts WHERE id=recurring.account_id) AS \"Account\""
                    .into(),
            ),
            Op::BillMember => item(PlanRole::Bill, PERSON.into()),
            Op::BillStatus => item(PlanRole::Bill, "status AS \"Status\"".into()),
            Op::BillDetails => item(
                PlanRole::Bill,
                "(SELECT trial_ends_on FROM recurring_details WHERE recurring_id=recurring.id) AS \"Trial ends\",
                 (SELECT notice_days FROM recurring_details WHERE recurring_id=recurring.id) AS \"Days of notice\",
                 (SELECT remind_days FROM recurring_details WHERE recurring_id=recurring.id) AS \"Remind days before\",
                 (SELECT cancel_url FROM recurring_details WHERE recurring_id=recurring.id) AS \"Web address\",
                 (SELECT note FROM recurring_details WHERE recurring_id=recurring.id) AS \"Note\""
                    .into(),
            ),
            Op::BillDelete => item(
                PlanRole::Bill,
                "amount AS \"Amount\", cadence AS \"How often\", status AS \"Status\"".into(),
            ),
            Op::TransferLink => {
                let side = |id: i64| {
                    self.plan_row(
                        "SELECT description AS _name, amount, date,
                         EXISTS(SELECT 1 FROM transfer_links WHERE out_transaction_id=?1 OR in_transaction_id=?1) AS linked,
                         deleted_at IS NOT NULL AS deleted FROM transactions WHERE id=?1",
                        &[&id],
                    )
                };
                let describe = |row: PlanState| {
                    let get = |key: &str| row.get(key).cloned().unwrap_or_default();
                    format!(
                        "{} on {}{}{}",
                        get("amount"),
                        get("date"),
                        if get("linked") == "1" { ", already linked" } else { "" },
                        if get("deleted") == "1" { ", deleted" } else { "" }
                    )
                };
                let first = side(plan.reference(PlanRole::Transaction)?)?;
                let name = first.get("_name").cloned().unwrap_or_default();
                let mut state = PlanState::new();
                state.insert("_name".into(), name);
                state.insert("One side".into(), describe(first));
                state.insert("Other side".into(), describe(side(plan.reference(PlanRole::Second)?)?));
                Ok(Some(state))
            }
            Op::TransferUnlink => Ok(Some(self.plan_row(
                "SELECT description AS _name, COALESCE((SELECT other.description||' '||other.amount FROM transfer_links l
                   JOIN transactions other ON other.id = CASE WHEN l.out_transaction_id=?1 THEN l.in_transaction_id ELSE l.out_transaction_id END
                   WHERE l.out_transaction_id=?1 OR l.in_transaction_id=?1),'Nothing') AS \"Linked to\"
                 FROM transactions WHERE id=?1",
                &[&plan.reference(PlanRole::Transaction)?],
            )?)),
            Op::DebtApply | Op::DebtUnapply => Ok(Some(self.plan_row(
                "SELECT description AS _name, amount AS \"Payment\",
                 COALESCE((SELECT amount FROM debt_payments WHERE source_transaction_id=?1),'No') AS \"Applied to a debt\"
                 FROM transactions WHERE id=?1 AND deleted_at IS NULL",
                &[&plan.reference(PlanRole::Transaction)?],
            )?)),
            _ => self.rest_state(plan),
        }
    }

    /// A name this change would take that something else already has.
    pub(super) fn plan_name_taken(&self, plan: &PlanAction<i64>) -> Result<Option<String>, SyncError> {
        use PlanOp as Op;
        let (table, name, but_not) = match plan.op {
            Op::AccountCreate => ("accounts", plan.text("name")?, None),
            Op::GoalCreate => ("buckets", plan.text("name")?, None),
            Op::GoalRename => ("buckets", plan.text("name")?, Some(plan.reference(PlanRole::Goal)?)),
            Op::MemberCreate => ("family_members", plan.text("name")?, None),
            Op::MemberRename => ("family_members", plan.text("name")?, Some(plan.reference(PlanRole::Member)?)),
            Op::CategoryCreate => ("categories", plan.text("name")?, None),
            Op::CategoryRename if !plan.text("name")?.eq_ignore_ascii_case(plan.text("new")?) => ("categories", plan.text("new")?, None),
            _ => return Ok(None),
        };
        let own = if table == "categories" {
            String::new()
        } else {
            format!(" AND id<>{}", but_not.unwrap_or(0))
        };
        let taken: bool = self.conn.query_row(
            &format!("SELECT EXISTS(SELECT 1 FROM {table} WHERE name=?1 COLLATE NOCASE{own})"),
            [name.trim()],
            |r| r.get(0),
        )?;
        Ok(taken.then(|| name.trim().to_string()))
    }

    pub(super) fn execute_plan(&self, plan: &PlanAction<i64>, now: chrono::NaiveDateTime) -> Result<Vec<SyncOutput>, SyncError> {
        use PlanOp as Op;
        let output = |entity, id: i64| {
            Ok::<_, SyncError>(vec![SyncOutput {
                entity,
                id: SyncRowId::new(id)?,
                slot: 0,
            }])
        };
        let account = || plan.reference(PlanRole::Account);
        let goal = || plan.reference(PlanRole::Goal);
        let bill = || plan.reference(PlanRole::Bill);
        let transaction = || plan.reference(PlanRole::Transaction);
        let member = plan.optional_ref(PlanRole::Member);
        let kind = |key| crate::models::AccountType::parse(plan.text(key)?).ok_or(SyncError::InvalidInput("unknown account type"));
        let name = |key| -> Result<&str, SyncError> {
            let value = plan.text(key)?.trim();
            if value.is_empty() || value.chars().count() > 256 {
                return Err(SyncError::InvalidInput("a name is invalid"));
            }
            Ok(value)
        };
        // A category named here must still exist, or the change would silently do nothing.
        let existing_category = || -> Result<&str, SyncError> {
            let value = plan.text("name")?;
            let found: bool = self
                .conn
                .query_row("SELECT EXISTS(SELECT 1 FROM categories WHERE name=?1)", [value], |r| r.get(0))?;
            found.then_some(value).ok_or(SyncError::InvalidInput("that category is gone"))
        };
        match plan.op {
            Op::AccountCreate => {
                let id = self
                    .create_account(name("name")?, kind("type")?)?
                    .ok_or(SyncError::InvalidInput("that account name is taken"))?;
                return output(SyncEntity::Account, id);
            }
            Op::AccountType => self.update_account_type(account()?, kind("type")?)?,
            Op::AccountDetails => self.set_account_details(account()?, plan.optional("institution"), plan.optional("mask"))?,
            Op::AccountStartingBalance => self.set_account_starting_balance(account()?, plan.parsed("balance")?)?,
            Op::AccountBalanceOverride => self.set_account_balance_override(account()?, plan.parsed("balance")?, plan.parsed("date")?)?,
            Op::AccountIcon => self.set_account_icon(account()?, plan.optional("icon"))?,
            Op::AccountRate => self.set_account_interest_rate(account()?, plan.parsed_optional("rate")?)?,
            Op::AccountHidden => self.set_account_hidden(account()?, plan.parsed("hidden")?)?,
            Op::AccountDebtPayoff => self.set_account_excluded_from_debt_payoff(account()?, plan.parsed("excluded")?)?,
            Op::AccountMember => self.set_account_member(account()?, member)?,
            Op::AccountDelete => {
                self.delete_account(account()?)?;
            }
            Op::GoalCreate => {
                let id = self.create_bucket(
                    name("name")?,
                    plan.parsed_optional("target")?,
                    plan.parsed_optional("target_date")?,
                    plan.optional_ref(PlanRole::Account),
                    plan.parsed_optional("sinking")?,
                    plan.optional("color"),
                    plan.optional("icon"),
                )?;
                return output(SyncEntity::Goal, id);
            }
            Op::GoalDetails => self.update_bucket_details(
                goal()?,
                plan.parsed_optional("target")?,
                plan.parsed_optional("target_date")?,
                plan.optional_ref(PlanRole::Account),
                plan.parsed_optional("sinking")?,
                plan.optional("color"),
                plan.optional("icon"),
            )?,
            Op::GoalRename => self.rename_bucket(goal()?, name("name")?)?,
            Op::GoalMember => self.set_bucket_member(goal()?, member)?,
            Op::GoalTracksAccount => self.set_bucket_tracks_account(goal()?, plan.parsed("tracks")?)?,
            Op::GoalContribution => self.add_bucket_contribution(goal()?, plan.parsed("date")?, plan.parsed("amount")?, plan.optional("note"))?,
            Op::GoalDelete => self.delete_bucket(goal()?)?,
            Op::BudgetSet => {
                validation::budget_line(name("group")?, name("period")?)?;
                self.set_budget(name("category")?, name("period")?, plan.parsed("amount")?, name("group")?)?
            }
            Op::BudgetCap => self.set_budget_cap(name("category")?, name("period")?, plan.parsed("enabled")?)?,
            Op::BudgetRollover => self.set_budget_rollover(name("category")?, name("period")?, plan.parsed("enabled")?)?,
            Op::BudgetDelete => self.delete_budget(name("category")?, name("period")?)?,
            Op::MonthReviewed => self.set_month_reviewed(plan.parsed("year")?, plan.parsed("month")?)?,
            Op::CategoryCreate => self.create_category(name("name")?, plan.optional("icon"))?,
            Op::CategoryIcon => self.set_category_icon(existing_category()?, plan.optional("icon"))?,
            Op::CategoryRename => {
                self.rename_category(existing_category()?, name("new")?)?;
            }
            Op::CategoryDelete => {
                self.delete_category(existing_category()?)?;
            }
            Op::BillCreate => {
                let id = self.create_recurring(
                    name("merchant")?,
                    plan.optional("category"),
                    plan.parsed("amount")?,
                    name("cadence")?,
                    plan.parsed("anchor")?,
                    plan.optional_ref(PlanRole::Account),
                )?;
                return output(SyncEntity::Bill, id);
            }
            Op::BillUpdate => self.update_recurring(
                bill()?,
                name("merchant")?,
                plan.optional("category"),
                plan.parsed("amount")?,
                name("cadence")?,
                plan.parsed("anchor")?,
                plan.optional_ref(PlanRole::Account),
            )?,
            Op::BillMember => self.set_recurring_member(bill()?, member)?,
            Op::BillStatus => self.set_recurring_status(bill()?, name("status")?)?,
            Op::BillDetails => self.set_recurring_details(
                bill()?,
                &crate::store::RecurringDetails {
                    trial_ends_on: plan.parsed_optional("trial")?,
                    notice_days: plan.parsed_optional("notice")?,
                    remind_days: plan.parsed_optional("remind")?,
                    cancel_url: plan.optional("url").map(str::to_string),
                    note: plan.optional("note").map(str::to_string),
                },
            )?,
            Op::BillDelete => self.delete_recurring(bill()?)?,
            Op::BillDismissPrice => self.dismiss_recurring_price_change(bill()?, plan.parsed("from")?, plan.parsed("to")?)?,
            Op::BillDismissCandidate => self.dismiss_recurring_candidate(name("merchant")?, plan.parsed("amount")?, name("cadence")?)?,
            Op::TransferLink => {
                if !self.link_transfer(transaction()?, plan.reference(PlanRole::Second)?)? {
                    return Err(SyncError::InvalidInput("those can't be linked"));
                }
            }
            Op::TransferUnlink => self.unlink_transfer(transaction()?)?,
            Op::TransferDismiss => {
                self.dismiss_transfer_candidates(&plan.pairs()?)?;
            }
            Op::TransferRestore => self.restore_transfer_candidates(&plan.pairs()?)?,
            Op::TransferReviewed => {
                let ids: Vec<i64> = plan.refs.iter().map(|(_, id)| *id).collect();
                self.mark_transfer_links_reviewed(&ids)?;
            }
            Op::DebtApply => {
                let source = transaction()?;
                self.apply_debt_payment(
                    source,
                    plan.reference(PlanRole::DebtAccount)?,
                    plan.parsed("amount")?,
                    plan.parsed("date")?,
                )?;
                let generated: i64 = self
                    .conn
                    .query_row(
                        "SELECT generated_transaction_id FROM debt_payments WHERE source_transaction_id=?1",
                        [source],
                        |r| r.get(0),
                    )
                    .map_err(|_| SyncError::InvalidInput("the payment wasn't applied"))?;
                return output(SyncEntity::Transaction, generated);
            }
            Op::DebtUnapply => self.unapply_debt_payment(transaction()?)?,
            Op::TransactionImport | Op::HoldingImport | Op::SetupImport => return self.execute_import(plan, false, now),
            _ => return self.execute_rest(plan, now),
        }
        Ok(Vec::new())
    }

    /// One row per value: what the phone wants and what the computer has now.
    pub(super) fn plan_rows(&self, plan: &PlanAction<i64>, recorded: Option<&PlanState>) -> Vec<SyncConflictRow> {
        use PlanOp as Op;
        let now = self.plan_state(plan).ok().flatten().unwrap_or_default();
        let money = |label: &str| {
            matches!(
                label,
                "Starting balance" | "Balance" | "Amount" | "Target" | "Monthly amount" | "Total" | "Payment" | "Value" | "Price"
            )
        };
        let row = |label: &str, phone: String, computer: String| SyncConflictRow {
            label: label.into(),
            phone,
            computer,
            money: money(label),
        };
        let at = |state: Option<&PlanState>, label: &str| state.and_then(|s| s.get(label)).cloned().unwrap_or_default();
        if plan.op.is_import() {
            return self.import_rows(plan);
        }
        let mut rows = Vec::new();
        let deletes = matches!(
            plan.op,
            Op::AccountDelete
                | Op::GoalDelete
                | Op::BudgetDelete
                | Op::CategoryDelete
                | Op::BillDelete
                | Op::MemberDelete
                | Op::AssetDelete
                | Op::HoldingDelete
                | Op::RuleDelete
        );
        if deletes {
            rows.push(row(
                kind_of(plan.op),
                "Deleted".into(),
                if now.is_empty() { "Gone" } else { "Kept" }.into(),
            ));
        } else if let Some(wanted) = self.rest_wanted(plan) {
            for (label, value) in wanted {
                let computer = at(Some(&now), &label);
                rows.push(row(&label, value, computer));
            }
        } else {
            let person = |role: PlanRole, table: &str| {
                plan.optional_ref(role).map(|id| {
                    self.conn
                        .query_row(&format!("SELECT name FROM {table} WHERE id=?1"), [id], |r| r.get::<_, String>(0))
                        .unwrap_or_else(|_| "Unknown".into())
                })
            };
            if matches!(plan.op, Op::AccountMember | Op::GoalMember | Op::BillMember) {
                let wanted = person(PlanRole::Member, "family_members").unwrap_or_else(|| "None".into());
                rows.push(row("Person", wanted, at(Some(&now), "Person")));
            } else if let Some(account) = person(PlanRole::Account, "accounts")
                && matches!(plan.op, Op::GoalCreate | Op::GoalDetails | Op::BillCreate | Op::BillUpdate)
            {
                rows.push(row("Account", account, at(Some(&now), "Account")));
            }
            for (key, value) in &plan.values {
                let Some(label) = label_of(plan.op, key) else { continue };
                let wanted = match value.as_str() {
                    "true" => "Yes".into(),
                    "false" => "No".into(),
                    "" => "None".into(),
                    other => other.to_string(),
                };
                rows.push(row(label, wanted, at(Some(&now), label)));
            }
        }
        // Anything else that moved since the phone looked.
        let keys: std::collections::BTreeSet<&String> = recorded.iter().flat_map(|s| s.keys()).chain(now.keys()).collect();
        for key in keys {
            if key.starts_with('_') || rows.iter().any(|r| &r.label == key) {
                continue;
            }
            if deletes || at(recorded, key) != at(Some(&now), key) {
                rows.push(row(key, at(recorded, key), at(Some(&now), key)));
            }
        }
        rows
    }
}

fn kind_of(op: PlanOp) -> &'static str {
    use PlanOp as Op;
    match op {
        Op::AccountCreate
        | Op::AccountType
        | Op::AccountDetails
        | Op::AccountStartingBalance
        | Op::AccountBalanceOverride
        | Op::AccountIcon
        | Op::AccountRate
        | Op::AccountHidden
        | Op::AccountDebtPayoff
        | Op::AccountMember
        | Op::AccountDelete => "Account",
        Op::GoalCreate | Op::GoalDetails | Op::GoalRename | Op::GoalMember | Op::GoalTracksAccount | Op::GoalContribution | Op::GoalDelete => "Goal",
        Op::BudgetSet | Op::BudgetCap | Op::BudgetRollover | Op::BudgetDelete => "Budget",
        Op::MonthReviewed => "Month review",
        Op::CategoryCreate | Op::CategoryIcon | Op::CategoryRename | Op::CategoryDelete => "Category",
        Op::BillCreate
        | Op::BillUpdate
        | Op::BillMember
        | Op::BillStatus
        | Op::BillDetails
        | Op::BillDelete
        | Op::BillDismissPrice | Op::BillDismissCandidate => {
            "Bill"
        }
        Op::TransferLink | Op::TransferUnlink | Op::TransferDismiss | Op::TransferRestore | Op::TransferReviewed => "Transfer",
        Op::DebtApply | Op::DebtUnapply => "Debt payment",
        Op::MemberCreate | Op::MemberRename | Op::MemberDelete => "Household member",
        Op::AssetCreate | Op::AssetValue | Op::AssetMember | Op::AssetDelete => "Asset",
        Op::HoldingCreate | Op::HoldingPrice | Op::HoldingDelete => "Holding",
        Op::InvestmentPlan => "Investment plan",
        Op::AllocationTarget => "Target mix",
        Op::Setting => "Setting",
        Op::RuleSave | Op::RuleDelete | Op::RuleTeach => "Rule",
        Op::Categorize => "Categorizing",
        Op::SignsFlip => "Flipped amounts",
        Op::AccountMove => "Account move",
        Op::AnomalyDismiss => "Alert",
        Op::ComparisonSave => "Comparison setup",
        Op::TransactionImport | Op::HoldingImport | Op::SetupImport => "Import",
    }
}

fn label_of(op: PlanOp, key: &str) -> Option<&'static str> {
    use PlanOp as Op;
    Some(match key {
        "type" => "Type",
        "institution" => "Institution",
        "mask" => "Last digits",
        "balance" if op == Op::AccountStartingBalance => "Starting balance",
        "balance" => "Balance",
        "icon" => "Icon",
        "rate" => "Interest rate",
        "hidden" => "Hidden",
        "excluded" => "Left out of payoff",
        "target" => "Target",
        "target_date" => "Target date",
        "sinking" => "Monthly amount",
        "color" => "Color",
        "tracks" => "Follows account balance",
        "new" => "Name",
        "name" if matches!(op, Op::CategoryIcon | Op::CategoryDelete | Op::CategoryRename) => return None,
        "name" | "merchant" => "Name",
        "amount" => "Amount",
        "group" => "Group",
        "enabled" if op == Op::BudgetCap => "Cap",
        "enabled" => "Rollover",
        "status" => "Status",
        "trial" => "Trial ends",
        "notice" => "Days of notice",
        "remind" => "Remind days before",
        "url" => "Web address",
        "cadence" => "How often",
        "anchor" => "Next date",
        "category" => "Category",
        "period" | "month" => "Month",
        "year" => "Year",
        "date" => "Date",
        "note" => "Note",
        _ => return None,
    })
}

/// What a held planning change is called.
pub(super) fn title<R>(plan: &PlanAction<R>, recorded: Option<&PlanState>) -> String {
    let name = recorded
        .and_then(|s| s.get("_name"))
        .map(String::as_str)
        .or_else(|| ["name", "merchant", "category", "pattern"].iter().find_map(|k| plan.optional(k)));
    if plan.op.is_import() {
        return super::import::title(plan);
    }
    match name {
        Some(name) => format!("{}: {name}", kind_of(plan.op)),
        None => kind_of(plan.op).into(),
    }
}
