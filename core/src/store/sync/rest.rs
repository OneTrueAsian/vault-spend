//! Household, assets, investments, settings, reconciliation, rules, moves, signs and comparisons.
//! These are the operations of `plan.rs` that need more than one line each.
use super::plan::PlanState;
use super::*;
use crate::categorizer;
use crate::classifier::Classifier;
use crate::store::{BalanceInput, ComparisonSetupError, FinishReconciliation, FlipSignsError, MoveError, MoveOutcome, MoveRequest, ReconcileSource};
use rusqlite::{OptionalExtension, params};
use rust_decimal::Decimal;

const SETTINGS: [(&str, &str); 7] = [
    ("apply_to_debt", "Apply payments to debts"),
    ("split_purchases", "Split purchases"),
    ("envelope_caps", "Spending caps"),
    ("budget_exclusion", "Leaving items out of budgets"),
    ("rollover", "Budget rollover"),
    ("safe_to_spend", "Safe to spend"),
    ("auto_link", "Link matching transfers"),
];
fn setting_label(name: &str) -> Result<&'static str, SyncError> {
    SETTINGS
        .iter()
        .find(|(key, _)| *key == name)
        .map(|(_, label)| *label)
        .ok_or(SyncError::InvalidInput("unknown setting"))
}
fn on_off(value: bool) -> String {
    if value { "On" } else { "Off" }.into()
}
fn none() -> String {
    "None".into()
}
fn refused(message: impl ToString) -> SyncError {
    SyncError::Refused(message.to_string())
}
fn move_error(error: MoveError) -> SyncError {
    match error {
        MoveError::Db(e) => SyncError::Storage(e),
        other => refused(other),
    }
}
fn comparison_error(error: ComparisonSetupError) -> SyncError {
    match error {
        ComparisonSetupError::Db(e) => SyncError::Storage(e),
        other => refused(other),
    }
}

/// Puts the computer's row numbers where the phone's were in a saved comparison setup.
fn renumber(value: &mut serde_json::Value, ids: &BTreeIds) {
    use serde_json::Value;
    match value {
        Value::Object(map) => {
            let tagged = map.get("kind").and_then(Value::as_str).map(str::to_owned);
            if let (Some(kind), Some(id)) = (tagged, map.get("id").and_then(Value::as_i64))
                && let Some(new) = ids.get(&(kind, id))
            {
                map.insert("id".into(), Value::from(*new));
            }
            if let Some(Value::Array(accounts)) = map.get_mut("accountIds") {
                for account in accounts {
                    if let Some(new) = account.as_i64().and_then(|id| ids.get(&("account".to_string(), id))) {
                        *account = Value::from(*new);
                    }
                }
            }
            map.values_mut().for_each(|v| renumber(v, ids));
        }
        Value::Array(items) => items.iter_mut().for_each(|v| renumber(v, ids)),
        _ => {}
    }
}
type BTreeIds = std::collections::BTreeMap<(String, i64), i64>;

impl PlanAction<i64> {
    fn all(&self, role: PlanRole) -> Vec<i64> {
        self.refs.iter().filter(|(r, _)| *r == role).map(|(_, id)| *id).collect()
    }
    fn balance_inputs(&self) -> Result<Vec<BalanceInput>, SyncError> {
        self.all(PlanRole::Balance)
            .into_iter()
            .enumerate()
            .map(|(n, account_id)| {
                let given = self.text(&format!("balance.{n}"))?;
                let keep = given == "keep";
                Ok(BalanceInput {
                    account_id,
                    keep,
                    value: (!keep).then(|| given.to_string()),
                })
            })
            .collect()
    }
}

impl Store {
    fn plan_name(&self, table: &str, id: i64) -> Result<String, SyncError> {
        Ok(self
            .conn
            .query_row(&format!("SELECT name FROM {table} WHERE id=?1"), [id], |r| r.get(0))
            .optional()?
            .unwrap_or_else(|| "Unknown".into()))
    }

    fn rule_for(&self, pattern: &str) -> Result<String, SyncError> {
        Ok(self
            .conn
            .query_row("SELECT category FROM rules WHERE pattern=?1 COLLATE NOCASE", [pattern.trim()], |r| {
                r.get(0)
            })
            .optional()?
            .unwrap_or_else(none))
    }

    /// `plan_state` for the operations kept here.
    pub(super) fn rest_state(&self, plan: &PlanAction<i64>) -> Result<Option<PlanState>, SyncError> {
        use PlanOp as Op;
        let item = |role: PlanRole, columns: &str| -> Result<Option<PlanState>, SyncError> {
            let id = plan.reference(role)?;
            let table = role.entity().table();
            let name = if table == "holdings" { "symbol" } else { "name" };
            let state = self.plan_row(&format!("SELECT {name} AS _name, {columns} FROM {table} WHERE {table}.id=?1"), &[&id])?;
            if state.is_empty() {
                return Err(SyncError::Held(SyncHold::MissingReference {
                    entity: role.entity(),
                    id: SyncRowId::new(id)?,
                }));
            }
            Ok(Some(state))
        };
        let named = |name: String, label: &str, value: String| Some(PlanState::from([("_name".into(), name), (label.into(), value)]));
        Ok(match plan.op {
            Op::MemberRename => item(PlanRole::Member, "name AS \"Name\"")?,
            Op::MemberDelete => item(
                PlanRole::Member,
                "(SELECT COUNT(*) FROM accounts WHERE member_id=family_members.id)
                 + (SELECT COUNT(*) FROM transactions WHERE member_id=family_members.id AND deleted_at IS NULL)
                 + (SELECT COUNT(*) FROM recurring WHERE member_id=family_members.id)
                 + (SELECT COUNT(*) FROM buckets WHERE member_id=family_members.id)
                 + (SELECT COUNT(*) FROM assets WHERE member_id=family_members.id) AS \"Things assigned\"",
            )?,
            Op::AssetValue => item(PlanRole::Asset, "value AS \"Value\", valued_on AS \"As of\"")?,
            Op::AssetMember => item(PlanRole::Asset, "(SELECT name FROM family_members WHERE id=member_id) AS \"Person\"")?,
            Op::AssetDelete => item(PlanRole::Asset, "value AS \"Value\"")?,
            Op::HoldingPrice => item(PlanRole::Holding, "price AS \"Price\"")?,
            Op::HoldingDelete => item(PlanRole::Holding, "shares AS \"Shares\", price AS \"Price\"")?,
            Op::InvestmentPlan => {
                let account = plan.reference(PlanRole::Account)?;
                let saved = self.get_investment_plan(account)?;
                let mut state = PlanState::from([
                    ("_name".into(), self.plan_name("accounts", account)?),
                    ("Monthly amount".into(), saved.monthly_contribution.map_or_else(none, |v| v.to_string())),
                    ("Assumed return".into(), saved.annual_return_pct.to_string()),
                    ("Withdraw month".into(), saved.withdraw_month.map_or_else(none, |v| v.to_string())),
                    ("Withdraw years".into(), saved.withdraw_years.map_or_else(none, |v| v.to_string())),
                ]);
                if plan.optional("inflation").is_some() {
                    state.insert("Inflation".into(), self.get_inflation_pct()?.to_string());
                }
                Some(state)
            }
            Op::AllocationTarget => {
                let class = plan.text("class")?;
                let percent: Option<String> = self
                    .conn
                    .query_row("SELECT percent FROM allocation_targets WHERE asset_class=?1", [class], |r| r.get(0))
                    .optional()?;
                named(class.into(), "Percent", percent.unwrap_or_else(none))
            }
            Op::Setting => {
                let name = plan.text("name")?;
                let all = self.get_app_settings()?;
                let value = match name {
                    "apply_to_debt" => all.apply_to_debt_enabled,
                    "split_purchases" => all.split_purchases_enabled,
                    "envelope_caps" => all.envelope_caps_enabled,
                    "budget_exclusion" => all.budget_exclusion_enabled,
                    "rollover" => all.rollover_enabled,
                    "safe_to_spend" => all.safe_to_spend_enabled,
                    _ => all.auto_link_transfers,
                };
                let label = setting_label(name)?;
                named(label.into(), label, on_off(value))
            }
            Op::ReconcileFinish => {
                let account = plan.reference(PlanRole::Account)?;
                let date = plan.parsed("date")?;
                let status = self.reconcile_status(account, date, None, Decimal::ZERO)?;
                let mut state = PlanState::from([("_name".into(), self.plan_name("accounts", account)?)]);
                state.insert(
                    "Ticked transactions".into(),
                    format!("{} totalling {}", status.ticked_count, status.ticked_change.normalize()),
                );
                state.insert(
                    "Last statement balance".into(),
                    status.starting_point.map_or_else(none, |v| v.normalize().to_string()),
                );
                Some(state)
            }
            Op::RuleSave | Op::RuleDelete | Op::RuleTeach => {
                let pattern = plan.text("pattern")?;
                let mut state = PlanState::from([("_name".into(), pattern.into()), ("Rule".into(), self.rule_for(pattern)?)]);
                if let Some(old) = plan.optional("replacing") {
                    state.insert("Replaced rule".into(), self.rule_for(old)?);
                }
                Some(state)
            }
            Op::SignsFlip => {
                let mut amounts = Vec::new();
                let mut name = String::new();
                for id in plan.all(PlanRole::Transaction) {
                    let row = self.sync_transaction_snapshot(id)?;
                    if name.is_empty() {
                        name = row.description;
                    }
                    amounts.push(if row.deleted { "deleted".into() } else { row.amount });
                }
                named(name, "Amounts", amounts.join(", "))
            }
            Op::AccountMove => {
                let mut rows = Vec::new();
                let mut name = String::new();
                for id in plan.all(PlanRole::Transaction) {
                    let row = self.sync_transaction_snapshot(id)?;
                    if name.is_empty() {
                        name = row.description;
                    }
                    let account = self.plan_name("accounts", row.account)?;
                    let gone = if row.deleted { " (deleted)" } else { "" };
                    rows.push(format!("{} {} in {account}{gone}", row.date, row.amount));
                }
                let mut state = PlanState::from([("_name".into(), name), ("Transactions".into(), rows.join(", "))]);
                // What the balances given for the move were judged against.
                for account in plan.all(PlanRole::Balance) {
                    let label = format!("{} before the move", self.plan_name("accounts", account)?);
                    let (total, saved): (String, String) = self.conn.query_row(
                        "SELECT CAST(COALESCE(ROUND(SUM(CAST(amount AS REAL)),2),0) AS TEXT),
                         COALESCE((SELECT GROUP_CONCAT(reset_date||' '||balance, ', ') FROM (SELECT * FROM balance_resets WHERE account_id=?1 ORDER BY reset_date,id)),'None')
                         FROM transactions WHERE account_id=?1 AND deleted_at IS NULL",
                        [account],
                        |r| Ok((r.get(0)?, r.get(1)?)),
                    )?;
                    state.insert(label, format!("transactions {total}, saved balances {saved}"));
                }
                Some(state)
            }
            Op::ComparisonSave => {
                let revision: i64 = self
                    .conn
                    .query_row("SELECT revision FROM comparison_setup WHERE id=1", [], |r| r.get(0))
                    .optional()?
                    .unwrap_or(0);
                named("Comparisons".into(), "Saved version", revision.to_string())
            }
            _ => None,
        })
    }

    /// True when applying would leave the computer exactly as it is, or exactly as the phone wants,
    /// so a difference from what the phone saw isn't worth asking about.
    pub(super) fn rest_already_so(&self, plan: &PlanAction<i64>) -> Result<bool, SyncError> {
        use PlanOp as Op;
        Ok(match plan.op {
            Op::RuleSave if plan.optional("replacing").is_none() => self.rule_for(plan.text("pattern")?)? == plan.text("category")?,
            Op::RuleTeach => {
                let category = self.sync_transaction_snapshot(plan.reference(PlanRole::Transaction)?)?.category;
                category.as_deref() != Some(plan.text("category")?) || self.rule_for(plan.text("pattern")?)? == plan.text("category")?
            }
            _ => false,
        })
    }

    /// The phone's side of the choose screen: label and wanted value.
    pub(super) fn rest_wanted(&self, plan: &PlanAction<i64>) -> Option<Vec<(String, String)>> {
        use PlanOp as Op;
        let value = |key: &str| plan.optional(key).map_or_else(none, str::to_string);
        let rows = |pairs: &[(&str, String)]| Some(pairs.iter().map(|(l, v)| (l.to_string(), v.clone())).collect());
        match plan.op {
            Op::MemberCreate | Op::MemberRename => rows(&[("Name", value("name"))]),
            Op::AssetCreate => rows(&[("Name", value("name")), ("Value", value("value")), ("As of", value("date"))]),
            Op::AssetValue => rows(&[("Value", value("value")), ("As of", value("date"))]),
            Op::AssetMember => {
                let person = plan.optional_ref(PlanRole::Member);
                rows(&[(
                    "Person",
                    person.map_or_else(none, |id| self.plan_name("family_members", id).unwrap_or_else(|_| none())),
                )])
            }
            Op::HoldingCreate => rows(&[("Name", value("name")), ("Shares", value("shares")), ("Price", value("price"))]),
            Op::HoldingPrice => rows(&[("Price", value("price"))]),
            Op::InvestmentPlan => {
                let mut pairs = vec![
                    ("Monthly amount", value("monthly")),
                    ("Assumed return", value("return")),
                    ("Withdraw month", value("withdraw")),
                    ("Withdraw years", value("years")),
                ];
                if plan.optional("inflation").is_some() {
                    pairs.push(("Inflation", value("inflation")));
                }
                rows(&pairs)
            }
            Op::AllocationTarget => rows(&[("Percent", value("percent"))]),
            Op::Setting => {
                let label = setting_label(plan.optional("name")?).ok()?;
                rows(&[(label, on_off(plan.optional("enabled") == Some("true")))])
            }
            Op::ReconcileFinish => rows(&[("Statement date", value("date")), ("Statement balance", value("end"))]),
            Op::RuleSave | Op::RuleTeach => rows(&[("Rule", value("category"))]),
            Op::Categorize => rows(&[("Categorizing", "Guess the missing categories".into())]),
            Op::SignsFlip => rows(&[("Amounts", format!("Flip the sign of {}", plan.all(PlanRole::Transaction).len()))]),
            Op::AccountMove => {
                let to = self.plan_name("accounts", plan.reference(PlanRole::Account).ok()?).ok()?;
                rows(&[("Move to", format!("{} transaction(s) to {to}", plan.all(PlanRole::Transaction).len()))])
            }
            Op::AnomalyDismiss => rows(&[("Alert", "Dismissed".into())]),
            Op::ComparisonSave => rows(&[("Comparisons", "Your changes".into())]),
            _ => None,
        }
    }

    pub(super) fn execute_rest(&self, plan: &PlanAction<i64>, now: chrono::NaiveDateTime) -> Result<Vec<SyncOutput>, SyncError> {
        use PlanOp as Op;
        let today = now.date();
        let output = |entity, id: i64| {
            Ok::<_, SyncError>(vec![SyncOutput {
                entity,
                id: SyncRowId::new(id)?,
                slot: 0,
            }])
        };
        let name = |key| -> Result<&str, SyncError> {
            let value = plan.text(key)?.trim();
            if value.is_empty() || value.chars().count() > 256 {
                return Err(SyncError::InvalidInput("a name is invalid"));
            }
            Ok(value)
        };
        let amount = |key| -> Result<Decimal, SyncError> {
            let value: Decimal = plan.parsed(key)?;
            if value < Decimal::ZERO {
                return Err(SyncError::InvalidInput("an amount can't be negative"));
            }
            Ok(value)
        };
        let member = plan.optional_ref(PlanRole::Member);
        let account = || plan.reference(PlanRole::Account);
        let asset = || plan.reference(PlanRole::Asset);
        let holding = || plan.reference(PlanRole::Holding);
        // Best effort, as on the computer: a missed snapshot only leaves a gap in the value history.
        let snapshot = || {
            let _ = self.record_portfolio_snapshot(today);
        };
        match plan.op {
            Op::MemberCreate => return output(SyncEntity::Member, self.create_family_member(name("name")?)?),
            Op::MemberRename => self.rename_family_member(plan.reference(PlanRole::Member)?, name("name")?)?,
            Op::MemberDelete => self.delete_family_member(plan.reference(PlanRole::Member)?)?,
            Op::AssetCreate => {
                let id = self.create_asset(
                    name("name")?,
                    name("type")?,
                    amount("value")?,
                    plan.parsed("date")?,
                    plan.optional("notes"),
                )?;
                return output(SyncEntity::Asset, id);
            }
            Op::AssetValue => self.update_asset_value(asset()?, amount("value")?, plan.parsed("date")?)?,
            Op::AssetMember => self.set_asset_member(asset()?, member)?,
            Op::AssetDelete => self.delete_asset(asset()?)?,
            Op::HoldingCreate => {
                let id = self.create_holding(
                    account()?,
                    name("symbol")?,
                    name("name")?,
                    amount("shares")?,
                    amount("price")?,
                    amount("cost")?,
                    plan.optional("class"),
                )?;
                snapshot();
                return output(SyncEntity::Holding, id);
            }
            Op::HoldingPrice => {
                self.update_holding_price(holding()?, amount("price")?, today)?;
                snapshot();
            }
            Op::HoldingDelete => {
                self.delete_holding(holding()?)?;
                snapshot();
            }
            Op::InvestmentPlan => {
                let saved = crate::store::InvestmentPlan {
                    monthly_contribution: plan.parsed_optional("monthly")?,
                    annual_return_pct: plan.parsed("return")?,
                    withdraw_month: plan.parsed_optional("withdraw")?,
                    withdraw_years: plan.parsed_optional("years")?,
                };
                self.set_investment_plan_with_inflation(account()?, &saved, plan.parsed_optional("inflation")?, today)
                    .map_err(|e| match e {
                        crate::store::PlanError::Db(e) => SyncError::Storage(e),
                        other => refused(other),
                    })?;
            }
            Op::AllocationTarget => self.set_allocation_target(name("class")?, plan.parsed("percent")?)?,
            Op::Setting => {
                let enabled: bool = plan.parsed("enabled")?;
                match name("name")? {
                    "apply_to_debt" => self.set_apply_to_debt_enabled(enabled)?,
                    "split_purchases" => self.set_split_purchases_enabled(enabled)?,
                    "envelope_caps" => self.set_envelope_caps_enabled(enabled)?,
                    "budget_exclusion" => self.set_budget_exclusion_enabled(enabled)?,
                    "rollover" => self.set_rollover_enabled(enabled)?,
                    "safe_to_spend" => self.set_safe_to_spend_enabled(enabled)?,
                    "auto_link" => {
                        self.set_auto_link_transfers(enabled)?;
                        if enabled {
                            self.note_followup("link", 0)?;
                        }
                    }
                    _ => return Err(SyncError::InvalidInput("unknown setting")),
                }
            }
            Op::ReconcileFinish => {
                let request = FinishReconciliation {
                    account_id: account()?,
                    period_start: plan.parsed_optional("period_start")?,
                    statement_date: plan.parsed("date")?,
                    statement_start: plan.parsed_optional("start")?,
                    statement_end: plan.parsed("end")?,
                    source: ReconcileSource::Manual,
                };
                if self.finish_reconciliation(&request, now)?.is_none() {
                    return Err(refused("The numbers don't balance, so nothing was recorded."));
                }
            }
            Op::RuleSave => {
                let (pattern, category) = (name("pattern")?, name("category")?);
                self.create_category(category, None)?;
                match plan.optional("replacing") {
                    Some(old) => self.rename_rule(old, pattern, category)?,
                    None => self.upsert_rule(pattern, category)?,
                }
                if plan.parsed("apply")? {
                    self.apply_rule_to_existing(pattern, category)?;
                }
            }
            Op::RuleDelete => self.delete_rule(plan.text("pattern")?)?,
            Op::RuleTeach => {
                let row = self.sync_transaction_snapshot(plan.reference(PlanRole::Transaction)?)?;
                let category = plan.text("category")?;
                // The change that chose this category was given up, so there is nothing to learn.
                if row.category.as_deref() == Some(category) {
                    self.upsert_rule(name("pattern")?, category)?;
                }
            }
            Op::Categorize => {
                let ids: Vec<i64> = self
                    .all_transactions()?
                    .into_iter()
                    .filter(|t| t.transaction.category.is_none())
                    .map(|t| t.id)
                    .collect();
                for id in ids {
                    self.note_followup("guess", id)?;
                }
                self.note_followup("link", 0)?;
            }
            Op::SignsFlip => {
                let ids = plan.all(PlanRole::Transaction);
                for &id in &ids {
                    if self.sync_transaction_snapshot(id)?.settled {
                        return Err(SyncError::Held(SyncHold::MoveNeedsReview));
                    }
                }
                self.flip_transaction_signs(&ids).map_err(|e| match e {
                    FlipSignsError::Db(e) => SyncError::Storage(e),
                    FlipSignsError::Linked { .. } => SyncError::Held(SyncHold::LinkedTransaction),
                })?;
            }
            Op::AccountMove => {
                let ids = plan.all(PlanRole::Transaction);
                let destination = account()?;
                let balances = plan.balance_inputs()?;
                let preview = self.preview_account_move_with(&ids, destination, today, &balances).map_err(move_error)?;
                if !preview.can_commit {
                    return Err(SyncError::Held(SyncHold::MoveNeedsReview));
                }
                let request = MoveRequest {
                    ids: &ids,
                    destination,
                    expected_token: &preview.token,
                    today,
                    operation_id: plan.text("operation")?,
                    balances: &balances,
                };
                match self.commit_account_move(&request).map_err(move_error)? {
                    MoveOutcome::Moved(_) | MoveOutcome::NothingToMove(_) => {}
                    _ => return Err(SyncError::Held(SyncHold::MoveNeedsReview)),
                }
            }
            Op::AnomalyDismiss => self.dismiss_anomaly(plan.reference(PlanRole::Transaction)?, name("kind")?)?,
            Op::ComparisonSave => {
                // `ids` names, in order, what each reference was called on the phone.
                let mut ids = BTreeIds::new();
                let named = plan.optional("ids").into_iter().flat_map(|v| v.split(','));
                for (phone, (_, here)) in named.zip(&plan.refs) {
                    let (kind, id) = phone.split_once(':').ok_or(SyncError::InvalidInput("a reference is invalid"))?;
                    let id = id.parse().map_err(|_| SyncError::InvalidInput("a reference is invalid"))?;
                    ids.insert((kind.to_string(), id), *here);
                }
                let mut payload: serde_json::Value = serde_json::from_str(plan.text("payload")?)?;
                renumber(&mut payload, &ids);
                let setup = serde_json::from_value(payload)?;
                let revision = self.get_comparison_setup().map_err(comparison_error)?.revision;
                self.save_comparison_setup(revision, &setup, today).map_err(comparison_error)?;
            }
            _ => return Err(SyncError::InvalidInput("unknown change")),
        }
        Ok(Vec::new())
    }

    /// Whether a change recorded on this phone copy can name this row.
    pub fn sync_knows_row(&self, role: PlanRole, id: i64) -> Result<bool, SyncError> {
        let Some(scope) = self.issued_sync_scope()? else { return Ok(false) };
        let key = self.require_sync_scope(&scope)?;
        Ok(self.local_sync_reference(&key, role.entity(), id).is_ok())
    }

    pub(super) fn note_followup(&self, kind: &str, row: i64) -> Result<(), SyncError> {
        self.conn
            .execute("INSERT OR IGNORE INTO sync_followups(kind,row_id) VALUES(?1,?2)", params![kind, row])?;
        Ok(())
    }

    /// Guesses categories and links transfers for what a phone added. Call on the computer, once all
    /// of the phone's changes are answered, so it can't disagree with one still on its way.
    pub fn run_sync_followups(&self) -> Result<usize, SyncError> {
        let waiting: bool = self.conn.query_row("SELECT EXISTS(SELECT 1 FROM sync_followups)", [], |r| r.get(0))?;
        if !waiting {
            return Ok(0);
        }
        self.sync_unit(|| {
            let guesses: Vec<i64> = self
                .conn
                .prepare("SELECT row_id FROM sync_followups WHERE kind='guess' ORDER BY row_id")?
                .query_map([], |r| r.get(0))?
                .collect::<rusqlite::Result<_>>()?;
            let rules = self.load_rules()?;
            let history = self.labeled_history()?;
            let examples: Vec<(&str, &str)> = history.iter().map(|(d, c)| (d.as_str(), c.as_str())).collect();
            let classifier = Classifier::train(&examples);
            let mut guessed = 0;
            for id in guesses {
                let row: Option<String> = self
                    .conn
                    .query_row(
                        "SELECT description FROM transactions WHERE id=?1 AND category IS NULL AND deleted_at IS NULL",
                        [id],
                        |r| r.get(0),
                    )
                    .optional()?;
                let Some(description) = row else { continue };
                if let Some((category, source, confidence)) = categorizer::categorize(&description, &rules, &history, Some(&classifier))
                    && self.set_category_if_registered(id, &category, source, confidence)?
                {
                    guessed += 1;
                }
            }
            let linked = self.auto_link_transfers_if_enabled()?.len();
            self.conn.execute("DELETE FROM sync_followups", [])?;
            Ok(guessed + linked)
        })
    }
}
