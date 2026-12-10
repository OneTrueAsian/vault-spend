//! On a phone copy that sends its changes back, a command records the change instead of writing it.
//! Each function returns `None` on any other database, and the command then carries on as usual.
//! A command with no function here is refused on such a copy, so nothing is made only on the phone.
use super::AppState;
use budget_core::holding_import::HoldingInput;
use budget_core::setup_import::SetupImportResult;
use budget_core::store::sync::{
    FieldChange, LocalTransactionAction, PlanAction, PlanOp, PlanRole, SyncError, SyncHold, SyncOutput, SyncSplit, TransactionAction,
    TransactionDraft, TransactionPatch,
};
use budget_core::store::{ImportBatch, ImportBatchOutcome, RowCategory, SetupImportOutcome, StatementFinish, StatementFinished};
use rust_decimal::Decimal;

type Recorded<T> = Result<Option<T>, String>;

/// Whether this copy records changes for a computer.
pub(crate) fn records(state: &AppState) -> Result<bool, String> {
    state.store.records_changes().map_err(|e| e.to_string())
}

fn message(error: SyncError) -> String {
    match error {
        SyncError::Held(SyncHold::BalanceReview { .. }) => {
            "This account has a saved balance that can't be recalculated here. Make this change on your computer.".into()
        }
        SyncError::Held(SyncHold::LinkedTransaction) => {
            "This transaction is linked to a transfer or payment. Make this change on your computer.".into()
        }
        SyncError::Held(SyncHold::MoveNeedsReview) => "This change has to be made on your computer.".into(),
        SyncError::Storage(rusqlite_error) => {
            let text = rusqlite_error.to_string();
            match rusqlite_error {
                budget_core::store::StoreError::InvalidParameterName(message) => message,
                _ => text,
            }
        }
        SyncError::InvalidInput(reason) => format!("That change couldn't be saved: {reason}."),
        SyncError::Refused(message) => message,
        other => other.to_string(),
    }
}

fn run(state: &AppState, action: LocalTransactionAction) -> Result<Vec<SyncOutput>, String> {
    let scope = state
        .store
        .issued_sync_scope()
        .map_err(message)?
        .ok_or("This copy can't send changes. Sync again from your computer.")?;
    let operation = crate::mobile::devices::random()?;
    let now = chrono::Local::now().naive_local();
    state
        .store
        .record_sync_transaction(&scope, &operation, action, now)
        .map(|recorded| recorded.outputs)
        .map_err(message)
}

fn created(outputs: &[SyncOutput]) -> Result<i64, String> {
    outputs.first().map(|o| o.id.get()).ok_or_else(|| "The new item wasn't saved.".into())
}

/// A reviewed file import. `None` leaves it to the command.
pub(crate) fn import(state: &AppState, batch: &ImportBatch) -> Recorded<ImportBatchOutcome> {
    if !records(state)? {
        return Ok(None);
    }
    let plan = state.store.import_plan(batch).map_err(message)?;
    let scope = state
        .store
        .issued_sync_scope()
        .map_err(message)?
        .ok_or("This copy can't send changes. Sync again from your computer.")?;
    let operation = crate::mobile::devices::random()?;
    let recorded = state
        .store
        .record_sync_transaction(&scope, &operation, TransactionAction::Plan { plan }, chrono::Local::now().naive_local())
        .map_err(|error| match error {
            SyncError::LimitExceeded => {
                "This file is too big to bring in on the phone. Split it into smaller files, or import it on your computer.".into()
            }
            other => message(other),
        })?;
    let taught = batch
        .rows
        .iter()
        .filter_map(|row| match &row.category {
            RowCategory::Chosen(category) => Some((row.transaction.description.clone(), category.clone())),
            _ => None,
        })
        .collect();
    Ok(Some(ImportBatchOutcome {
        inserted_ids: recorded.outputs.iter().map(|o| o.id.get()).collect(),
        taught,
    }))
}

/// Reviewed holdings from a file. Returns how many were added.
pub(crate) fn import_holdings(state: &AppState, account_id: i64, rows: &[HoldingInput]) -> Recorded<usize> {
    if !records(state)? {
        return Ok(None);
    }
    let import = state.store.holding_import_plan(account_id, rows).map_err(message)?;
    plan(state, import)?;
    Ok(Some(rows.len()))
}

/// Reviewed rows from a setup file.
pub(crate) fn import_setup(state: &AppState, data: &SetupImportResult, period: &str) -> Recorded<SetupImportOutcome> {
    if !records(state)? {
        return Ok(None);
    }
    let (import, outcome) = state.store.setup_import_plan(data, period).map_err(message)?;
    plan(state, import)?;
    Ok(Some(outcome))
}

/// A finished statement review. What the computer would refuse is refused here, in the same words.
pub(crate) fn finish_statement(state: &AppState, finish: &StatementFinish) -> Recorded<StatementFinished> {
    if !records(state)? {
        return Ok(None);
    }
    let change = state.store.statement_plan(finish).map_err(message)?;
    plan(state, change)?;
    let reconciliation_id = state
        .store
        .latest_reconciliation(finish.account_id)
        .map_err(|e| e.to_string())?
        .ok_or("The reconciliation wasn't saved.")?;
    Ok(Some(StatementFinished {
        reconciliation_id,
        added: finish.add.len(),
        layout_id: None,
    }))
}

/// Any planning change. Returns the new row's number for one that makes something, else zero.
pub(crate) fn plan(state: &AppState, plan: PlanAction<i64>) -> Recorded<i64> {
    if !records(state)? {
        return Ok(None);
    }
    let outputs = run(state, TransactionAction::Plan { plan })?;
    Ok(Some(outputs.first().map_or(0, |o| o.id.get())))
}

pub(crate) fn on(op: PlanOp, role: PlanRole, id: i64) -> PlanAction<i64> {
    PlanAction::new(op).with(role, id)
}

/// A new account and everything given with it.
pub(crate) fn create_account(
    state: &AppState,
    name: &str,
    kind: &str,
    starting_balance: Option<Decimal>,
    institution: Option<&str>,
    mask: Option<&str>,
    icon: Option<&str>,
) -> Recorded<i64> {
    let create = PlanAction::new(PlanOp::AccountCreate).set("name", name).set("type", kind);
    let Some(id) = plan(state, create)? else { return Ok(None) };
    if let Some(balance) = starting_balance {
        plan(state, on(PlanOp::AccountStartingBalance, PlanRole::Account, id).set("balance", balance))?;
    }
    if institution.is_some() || mask.is_some() {
        let details = on(PlanOp::AccountDetails, PlanRole::Account, id);
        plan(state, details.maybe("institution", institution).maybe("mask", mask))?;
    }
    if let Some(icon) = icon {
        plan(state, on(PlanOp::AccountIcon, PlanRole::Account, id).set("icon", icon))?;
    }
    Ok(Some(id))
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn create_transaction(
    state: &AppState,
    account: i64,
    date: chrono::NaiveDate,
    description: &str,
    amount: Decimal,
    category: Option<String>,
    member: Option<i64>,
    notes: Option<String>,
) -> Recorded<i64> {
    if !records(state)? {
        return Ok(None);
    }
    let mut draft = TransactionDraft::new(date.to_string(), description, amount.to_string());
    draft.category = category;
    draft.member = member;
    draft.notes = notes;
    created(&run(state, TransactionAction::Create { account, draft })?).map(Some)
}

/// The same edit to each of these transactions.
pub(crate) fn edit(state: &AppState, ids: &[i64], patch: impl Fn() -> TransactionPatch<i64>) -> Recorded<()> {
    if !records(state)? {
        return Ok(None);
    }
    for &transaction in ids {
        run(state, TransactionAction::Edit { transaction, patch: patch() })?;
    }
    Ok(Some(()))
}

pub(crate) fn category(name: &str) -> TransactionPatch<i64> {
    TransactionPatch {
        category: FieldChange::Set(Some(name.into())),
        ..Default::default()
    }
}

pub(crate) fn splits(lines: &[(String, Decimal, Option<String>)]) -> TransactionPatch<i64> {
    TransactionPatch {
        splits: Some(
            lines
                .iter()
                .map(|(category, amount, note)| SyncSplit {
                    category: Some(category.clone()),
                    amount: amount.to_string(),
                    note: note.clone(),
                })
                .collect(),
        ),
        ..Default::default()
    }
}

/// Adds or removes one tag, keeping the others.
pub(crate) fn tag(state: &AppState, transaction: i64, name: &str, add: bool) -> Recorded<()> {
    if !records(state)? {
        return Ok(None);
    }
    let mut tags = state.store.transaction_tags(transaction).map_err(|e| e.to_string())?;
    tags.retain(|t| !t.eq_ignore_ascii_case(name.trim()));
    if add {
        tags.push(name.into());
    }
    edit(state, &[transaction], || TransactionPatch {
        tags: Some(tags.clone()),
        ..Default::default()
    })
}

pub(crate) fn delete(state: &AppState, ids: &[i64]) -> Recorded<()> {
    if !records(state)? {
        return Ok(None);
    }
    for &transaction in ids {
        run(state, TransactionAction::Delete { transaction })?;
    }
    Ok(Some(()))
}

pub(crate) fn restore(state: &AppState, ids: &[i64]) -> Recorded<()> {
    if !records(state)? {
        return Ok(None);
    }
    for &transaction in ids {
        run(state, TransactionAction::Restore { transaction })?;
    }
    Ok(Some(()))
}

/// A category chosen by hand also teaches the rule for that description, as it does on the computer.
pub(crate) fn recategorize(state: &AppState, ids: &[i64], name: &str) -> Recorded<()> {
    if edit(state, ids, || category(name))?.is_none() {
        return Ok(None);
    }
    for &id in ids {
        let Some(description) = state.store.transaction_description(id).map_err(|e| e.to_string())? else {
            continue;
        };
        let teach = on(PlanOp::RuleTeach, PlanRole::Transaction, id)
            .set("pattern", description.trim())
            .set("category", name.trim());
        plan(state, teach)?;
    }
    Ok(Some(()))
}

/// Flips the sign of the transactions that are still there. Returns them with their accounts.
pub(crate) fn flip_signs(state: &AppState, ids: &[i64]) -> Recorded<(usize, Vec<i64>)> {
    if !records(state)? {
        return Ok(None);
    }
    let all = state.store.all_transactions().map_err(|e| e.to_string())?;
    let found: Vec<_> = all.iter().filter(|t| ids.contains(&t.id)).collect();
    if found.is_empty() {
        return Ok(Some((0, Vec::new())));
    }
    let mut change = PlanAction::new(PlanOp::SignsFlip);
    for t in &found {
        change = change.with(PlanRole::Transaction, t.id);
    }
    plan(state, change)?;
    let accounts: std::collections::BTreeSet<i64> = found.iter().map(|t| t.account_id).collect();
    Ok(Some((found.len(), accounts.into_iter().collect())))
}

/// Records a move the person has reviewed, with the balances they gave. The caller has checked that
/// the plan they saw is still the plan.
pub(crate) fn account_move(
    state: &AppState,
    ids: &[i64],
    destination: i64,
    operation: &str,
    balances: &[budget_core::store::BalanceInput],
) -> Recorded<()> {
    if !records(state)? {
        return Ok(None);
    }
    let mut change = on(PlanOp::AccountMove, PlanRole::Account, destination).set("operation", operation);
    for &id in ids {
        change = change.with(PlanRole::Transaction, id);
    }
    for (n, balance) in balances.iter().enumerate() {
        let given = if balance.keep {
            "keep"
        } else {
            balance.value.as_deref().unwrap_or_default()
        };
        change = change.with(PlanRole::Balance, balance.account_id).set(&format!("balance.{n}"), given);
    }
    plan(state, change)?;
    Ok(Some(()))
}

/// Records a finished reconciliation, or says it doesn't balance without recording anything.
pub(crate) fn reconcile(state: &AppState, req: &budget_core::store::FinishReconciliation) -> Recorded<bool> {
    if !records(state)? {
        return Ok(None);
    }
    let status = state
        .store
        .reconcile_status(req.account_id, req.statement_date, req.statement_start, req.statement_end)
        .map_err(|e| e.to_string())?;
    if status.difference != Some(Decimal::ZERO) {
        return Ok(Some(false));
    }
    let change = on(PlanOp::ReconcileFinish, PlanRole::Account, req.account_id)
        .set("date", req.statement_date)
        .set("end", req.statement_end)
        .maybe("start", req.statement_start)
        .maybe("period_start", req.period_start);
    plan(state, change)?;
    Ok(Some(true))
}

/// Records a comparison setup. Rows it names that were made on this phone are renumbered at sync.
pub(crate) fn comparison(state: &AppState, setup: &budget_core::comparisons::setup::ComparisonSetup) -> Recorded<()> {
    if !records(state)? {
        return Ok(None);
    }
    let payload = serde_json::to_value(setup).map_err(|e| e.to_string())?;
    let mut referenced = std::collections::BTreeSet::new();
    references(&payload, &mut referenced);
    let mut change = PlanAction::new(PlanOp::ComparisonSave).set("payload", &payload);
    let mut named = Vec::new();
    for (kind, id) in referenced {
        let role = match kind.as_str() {
            "account" => PlanRole::Account,
            "asset" => PlanRole::Asset,
            _ => PlanRole::Member,
        };
        // Something already deleted keeps its number and is reported by the setup screen as before.
        if state.store.sync_knows_row(role, id).map_err(|e| e.to_string())? {
            change = change.with(role, id);
            named.push(format!("{kind}:{id}"));
        }
    }
    plan(state, change.set("ids", named.join(",")))?;
    Ok(Some(()))
}

/// Every account, asset and household member a comparison setup points at.
fn references(value: &serde_json::Value, found: &mut std::collections::BTreeSet<(String, i64)>) {
    use serde_json::Value;
    match value {
        Value::Object(map) => {
            if let (Some(kind @ ("account" | "asset" | "member")), Some(id)) =
                (map.get("kind").and_then(Value::as_str), map.get("id").and_then(Value::as_i64))
            {
                found.insert((kind.into(), id));
            }
            if let Some(Value::Array(accounts)) = map.get("accountIds") {
                found.extend(accounts.iter().filter_map(Value::as_i64).map(|id| ("account".to_string(), id)));
            }
            map.values().for_each(|v| references(v, found));
        }
        Value::Array(items) => items.iter().for_each(|v| references(v, found)),
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use budget_core::models::AccountType;
    use budget_core::store::{
        sync::{SyncAuthority, SyncCopyIdentity},
        Store,
    };

    struct Pair {
        mac: Store,
        phone: AppState,
        dir: std::path::PathBuf,
    }
    impl Drop for Pair {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }
    fn pair(name: &str) -> Pair {
        let dir = std::env::temp_dir().join(format!("phone-record-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let mac = AppState::open(dir.join("computer.db")).unwrap().store;
        mac.create_account("Practice Checking", AccountType::Checking).unwrap();
        mac.create_account("Practice Savings", AccountType::Savings).unwrap();
        let identity = SyncCopyIdentity {
            profile_id: "main".into(),
            incarnation: "one".into(),
            device_id: "phone".into(),
            copy_id: "copy".into(),
        };
        mac.export_sync_copy(&dir.join("phone.db"), identity, true).unwrap();
        let phone = AppState::open(dir.join("phone.db")).expect("an editable copy opens");
        Pair { mac, phone, dir }
    }
    impl Pair {
        fn send(&self) -> usize {
            let scope = self.phone.store.issued_sync_scope().unwrap().unwrap();
            let entries = self.phone.store.pending_sync_entries(&scope, 1000).unwrap();
            let authority = SyncAuthority {
                profile_id: "main".into(),
                incarnation: "one".into(),
            };
            for item in self.mac.replay_sync_batch(&authority, &entries, &[], &mut || Ok(())).unwrap() {
                assert!(matches!(item.outcome, budget_core::store::sync::SyncItemOutcome::Applied(_)), "{item:?}");
            }
            entries.len()
        }
    }
    fn money(value: &str) -> Decimal {
        value.parse().unwrap()
    }
    fn date() -> chrono::NaiveDate {
        "2026-12-09".parse().unwrap()
    }

    #[test]
    fn what_is_recorded_on_the_phone_arrives_on_the_computer() {
        let pair = pair("flow");
        let state = &pair.phone;
        let account = create_account(state, "Pot", "savings", Some(money("100")), Some("Bank"), Some("1111"), Some("savings"))
            .unwrap()
            .unwrap();
        let id = create_transaction(state, account, date(), "Coffee", money("-4.50"), Some("Groceries".into()), None, None)
            .unwrap()
            .unwrap();
        edit(state, &[id], || category("Dining Out")).unwrap().unwrap();
        edit(state, &[id], || {
            splits(&[("Groceries".into(), money("-2"), None), ("Dining Out".into(), money("-2.50"), None)])
        })
        .unwrap()
        .unwrap();
        tag(state, id, "work", true).unwrap().unwrap();
        tag(state, id, "later", true).unwrap().unwrap();
        tag(state, id, "work", false).unwrap().unwrap();
        delete(state, &[id]).unwrap().unwrap();
        restore(state, &[id]).unwrap().unwrap();
        plan(state, on(PlanOp::AccountHidden, PlanRole::Account, account).set("hidden", true))
            .unwrap()
            .unwrap();
        assert!(pair.send() > 10);
        let account_row = |s: &Store| {
            let all = s.list_accounts(date()).unwrap();
            let a = all.into_iter().find(|a| a.account.name == "Pot").unwrap();
            (a.starting_balance, a.institution, a.mask, a.icon_key, a.hidden, a.current_balance)
        };
        assert_eq!(account_row(&pair.mac), account_row(&state.store));
        let row = |s: &Store| {
            let t = s.all_transactions().unwrap().pop().unwrap();
            (t.transaction.description.clone(), t.transaction.amount, s.transaction_tags(t.id).unwrap())
        };
        assert_eq!(row(&pair.mac), row(&state.store));
        assert_eq!(row(&pair.mac).2, vec!["later".to_string()]);
    }

    #[test]
    fn a_category_chosen_on_the_phone_teaches_the_rule_on_both() {
        let pair = pair("teach");
        let state = &pair.phone;
        let account = state.store.find_account_by_name("Practice Checking").unwrap().unwrap();
        let id = create_transaction(state, account, date(), "Corner Cafe", money("-4.50"), None, None, None)
            .unwrap()
            .unwrap();
        recategorize(state, &[id], "Dining Out").unwrap().unwrap();
        pair.send();
        for store in [&pair.mac, &state.store] {
            let rules = store.list_rules().unwrap();
            assert!(
                rules.iter().any(|r| r.pattern == "Corner Cafe" && r.category == "Dining Out"),
                "{rules:?}"
            );
        }
    }

    #[test]
    fn a_move_reviewed_on_the_phone_answers_like_the_computer_and_arrives_there() {
        let pair = pair("move");
        let state = &pair.phone;
        let find = |name: &str| state.store.find_account_by_name(name).unwrap().unwrap();
        let (from, to) = (find("Practice Checking"), find("Practice Savings"));
        let id = create_transaction(state, from, date(), "Coffee", money("-4.50"), None, None, None)
            .unwrap()
            .unwrap();
        let preview = state.store.preview_account_move(&[id], to, date()).unwrap();
        let ask = |token: &str| {
            let reply = crate::commands::transactions::record_account_move(state, &[id], to, token, date(), "move-1", &[], account_move).unwrap();
            serde_json::to_value(reply).unwrap()
        };
        assert_eq!(ask("an older plan")["status"], "stale_preview");
        let moved = ask(&preview.token);
        assert_eq!((moved["status"].as_str(), moved["movedCount"].as_u64()), (Some("moved"), Some(1)));
        // Asked again after a lost reply, it answers the same without moving twice.
        assert_eq!(ask(&preview.token)["replayed"], true);
        pair.send();
        let account = pair.mac.all_transactions().unwrap()[0].account_id;
        assert_eq!(
            pair.mac
                .list_accounts(date())
                .unwrap()
                .iter()
                .find(|a| a.id == account)
                .unwrap()
                .account
                .name,
            "Practice Savings"
        );
    }

    #[test]
    fn a_reconciliation_is_recorded_only_when_it_balances() {
        let pair = pair("reconcile");
        let state = &pair.phone;
        let account = state.store.find_account_by_name("Practice Checking").unwrap().unwrap();
        let id = create_transaction(state, account, date(), "Coffee", money("-4.50"), None, None, None)
            .unwrap()
            .unwrap();
        edit(state, &[id], || TransactionPatch {
            cleared: Some(true),
            ..Default::default()
        })
        .unwrap();
        let request = |end: &str| budget_core::store::FinishReconciliation {
            account_id: account,
            period_start: None,
            statement_date: date(),
            statement_start: Some(money("100")),
            statement_end: money(end),
            source: budget_core::store::ReconcileSource::Manual,
        };
        assert_eq!(reconcile(state, &request("90")).unwrap(), Some(false));
        assert_eq!(reconcile(state, &request("95.50")).unwrap(), Some(true));
        pair.send();
        assert!(pair.mac.last_balance_reconciliation(account).unwrap().is_some());
    }

    #[test]
    fn flipped_amounts_and_a_comparison_naming_a_new_account_arrive() {
        let pair = pair("flip");
        let state = &pair.phone;
        // The computer takes the next account number first.
        pair.mac.create_account("Elsewhere", AccountType::Checking).unwrap();
        let account = create_account(state, "Pot", "savings", None, None, None, None).unwrap().unwrap();
        let id = create_transaction(state, account, date(), "Coffee", money("-4.50"), None, None, None)
            .unwrap()
            .unwrap();
        assert_eq!(flip_signs(state, &[id]).unwrap(), Some((1, vec![account])));
        let mut setup = budget_core::comparisons::setup::ComparisonSetup::empty();
        setup.spending.account_ids = vec![account];
        comparison(state, &setup).unwrap().unwrap();
        pair.send();
        let pot = pair.mac.find_account_by_name("Pot").unwrap().unwrap();
        assert_ne!(pot, account);
        assert_eq!(pair.mac.get_comparison_setup().unwrap().setup.unwrap().spending.account_ids, vec![pot]);
        assert_eq!(pair.mac.all_transactions().unwrap()[0].transaction.amount, money("4.50"));
    }

    #[test]
    fn a_file_imported_on_the_phone_arrives_on_the_computer_as_reviewed() {
        use crate::commands::import::{commit_import_for, preview_import_for, CommitImportRequest};
        let pair = pair("import");
        let mut phone = AppState::open(pair.dir.join("phone.db")).unwrap();
        let account = phone.store.find_account_by_name("Practice Checking").unwrap().unwrap();
        let file = pair.dir.join("bank.csv");
        std::fs::write(&file, "Date,Description,Amount\n2026-12-09,Corner Cafe,-4.50\n2026-12-08,Grocer,-20.00\n").unwrap();
        let path = file.to_string_lossy().into_owned();
        let preview = preview_import_for(&mut phone, &path, false, account, None, None).unwrap();

        // Choose "leave it" only for the rows the review would ask about.
        let asks = preview.rows.iter().filter(|r| r.matched_category.is_none() && r.suggestion.is_none());
        let row_choices = asks.map(|r| (r.index, None)).collect();

        let summary = commit_import_for(
            &mut phone,
            CommitImportRequest {
                path,
                invert_amounts: false,
                default_account_id: account,
                review_token: preview.review_token,
                included_indices: vec![0, 1],
                account_overrides: Default::default(),
                category_choices: None,
                row_choices,
                column_map: None,
                column_headers: None,
            },
        )
        .unwrap();

        assert_eq!(summary.inserted, 2);
        assert_eq!(pair.send(), 1, "one import is one change");
        let mut arrived: Vec<String> = pair
            .mac
            .all_transactions()
            .unwrap()
            .into_iter()
            .map(|t| t.transaction.description)
            .collect();
        arrived.sort();
        assert_eq!(arrived, ["Corner Cafe", "Grocer"]);
    }

    #[test]
    fn holdings_imported_on_the_phone_arrive_on_the_computer() {
        let pair = pair("holdings");
        let state = &pair.phone;
        let account = create_account(state, "Broker", "investment", None, None, None, None).unwrap().unwrap();
        let rows = [budget_core::holding_import::HoldingInput {
            symbol: "ABC".into(),
            name: "Practice Fund".into(),
            shares: "3".into(),
            price: "10".into(),
            cost_basis: "25".into(),
            asset_class: None,
        }];

        assert_eq!(import_holdings(state, account, &rows).unwrap(), Some(1));
        pair.send();

        let arrived = pair.mac.list_holdings(date()).unwrap();
        assert_eq!(arrived.len(), 1);
        assert_eq!(arrived[0].symbol, "ABC");
    }

    #[test]
    fn a_setup_file_imported_on_the_phone_arrives_on_the_computer() {
        let pair = pair("setup");
        let file = pair.dir.join("setup.csv");
        std::fs::write(&file, "Accounts\nName,Type,Starting Balance\nTravel Pot,savings,50\n").unwrap();
        let data = budget_core::setup_import::load_setup_csv(&file).unwrap();
        assert_eq!(data.accounts.len(), 1, "{:?}", data.errors);

        let outcome = import_setup(&pair.phone, &data, "2026-12").unwrap().unwrap();
        assert_eq!(outcome.accounts_created, 1);
        pair.send();

        assert!(pair.mac.find_account_by_name("Travel Pot").unwrap().is_some());
    }

    #[test]
    fn a_statement_reconciled_on_the_phone_reconciles_the_computer() {
        use crate::commands::statements::{finish_statement_reconciliation_for, read_statement_for, FinishDecisionsDto, ReadStatementArgs};
        let pair = pair("statement");
        let mut phone = AppState::open(pair.dir.join("phone.db")).unwrap();
        let account = phone.store.find_account_by_name("Practice Checking").unwrap().unwrap();
        let file = pair.dir.join("statement.csv");
        std::fs::write(&file, "Date,Description,Amount\n2026-12-05,Corner Cafe,-4.50\n").unwrap();
        let sessions = crate::statement_review::Sessions::default();
        let review = read_statement_for(
            &mut phone,
            &sessions,
            1,
            ReadStatementArgs {
                path: file.to_string_lossy().into_owned(),
                account_id: account,
                period_start: "2026-12-01".into(),
                period_end: "2026-12-09".into(),
            },
        )
        .unwrap()
        .review
        .unwrap();
        let row = &review.rows[0];

        let done = finish_statement_reconciliation_for(
            &mut phone,
            &sessions,
            1,
            &review.token,
            FinishDecisionsDto {
                add: vec![crate::commands::statements::AddDecision {
                    row: row.index,
                    date: row.date.clone(),
                    description: row.description.clone(),
                    amount: row.amount.clone(),
                }],
                starting_balance: Some("0".into()),
                ending_balance: Some("-4.50".into()),
                ..Default::default()
            },
        )
        .unwrap();

        assert_eq!(done.added, 1);
        assert_eq!(pair.send(), 1);
        assert_eq!(pair.mac.last_balance_reconciliation(account).unwrap().map(|r| r.0), Some(date()));
    }

    #[test]
    fn an_ordinary_database_is_left_to_the_command() {
        let pair = pair("ordinary");
        let computer = AppState::open(pair.dir.join("computer.db")).unwrap();
        assert_eq!(
            plan(&computer, PlanAction::new(PlanOp::CategoryCreate).set("name", "Pets")).unwrap(),
            None
        );
        assert_eq!(delete(&computer, &[1]).unwrap(), None);
        assert_eq!(tag(&computer, 1, "x", true).unwrap(), None);
    }
}
