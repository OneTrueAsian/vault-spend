//! Commands: accounts, household members, balance history and reconciling.

use super::phone_record::{self as phone, on};
use super::*;
use budget_core::store::sync::{PlanAction, PlanOp, PlanRole, TransactionPatch};

#[cfg(test)]
mod tests;

#[derive(Serialize)]
pub struct AccountDto {
    pub id: i64,
    pub name: String,
    pub account_type: String,
    pub starting_balance: String,
    pub current_balance: String,
    pub institution: Option<String>,
    pub mask: Option<String>,
    pub interest_rate: Option<String>,
    pub excluded_from_debt_payoff: bool,
    pub member_id: Option<i64>,
    pub member_name: Option<String>,
    /// A transaction dated on or before this can't move `current_balance`
    /// (see `StoredAccount::checkpoint_date`) — `None` if the account has
    /// never had a monthly rollover or manual balance correction.
    pub checkpoint_date: Option<String>,
    /// A transaction dated on or before this still can't move `current_balance`
    /// (see `StoredAccount::fixed_checkpoint_date`) - `None` when every late row counts.
    pub fixed_checkpoint_date: Option<String>,
    /// An explicit icon override (see `StoredAccount::icon_key`) — `None`
    /// means "keep guessing an icon from `account_type`."
    pub icon_key: Option<String>,
    /// The "Flip the signs" answer from the last import into this account
    /// (see `StoredAccount::import_flip_signs`) — `None` before the first.
    pub import_flip_signs: Option<bool>,
    /// Hidden from the Accounts list and the "where does this go" pickers (see `StoredAccount::hidden`).
    pub hidden: bool,
}

#[derive(Serialize)]
pub struct FamilyMemberDto {
    pub id: i64,
    pub name: String,
}

#[tauri::command]
pub fn create_account(
    name: String,
    account_type: String,
    starting_balance: Option<String>,
    institution: Option<String>,
    mask: Option<String>,
    icon_key: Option<String>,
    state: tauri::State<AppStateHandle>,
) -> Result<i64, String> {
    crate::icon_keys::check_icon_key(icon_key.as_deref())?;
    let state = state.lock()?;
    let account_type = AccountType::parse(&account_type).unwrap_or(AccountType::Other);
    // Validated *before* the account is created — an invalid balance must
    // fail cleanly with nothing written, not leave a zero-balance orphan
    // account behind because validation happened after the first write in
    // this sequence of otherwise-separate calls.
    let starting_balance = starting_balance.map(|b| parse_amount(&b)).transpose()?;
    if let Some(id) = phone::create_account(
        &state,
        &name,
        account_type.as_str(),
        starting_balance,
        institution.as_deref(),
        mask.as_deref(),
        icon_key.as_deref(),
    )? {
        return Ok(id);
    }
    // Never reuse an account with the same name: the balance and details below would overwrite it.
    let Some(id) = state.store.create_account(&name, account_type).map_err(|e| e.to_string())? else {
        return Err(format!(
            "You already have an account called \"{}\". Choose a different name.",
            name.trim()
        ));
    };
    if let Some(balance) = starting_balance {
        state.store.set_account_starting_balance(id, balance).map_err(|e| e.to_string())?;
    }
    if institution.is_some() || mask.is_some() {
        state
            .store
            .set_account_details(id, institution.as_deref(), mask.as_deref())
            .map_err(|e| e.to_string())?;
    }
    if let Some(icon_key) = icon_key {
        state.store.set_account_icon(id, Some(&icon_key)).map_err(|e| e.to_string())?;
    }
    Ok(id)
}

#[tauri::command]
pub fn list_accounts(state: tauri::State<AppStateHandle>) -> Result<Vec<AccountDto>, String> {
    let state = state.lock()?;
    let today = chrono::Local::now().date_naive();
    let accounts = state.store.list_accounts(today).map_err(|e| e.to_string())?;

    Ok(accounts.into_iter().map(account_dto).collect())
}

pub(super) fn account_dto(a: budget_core::store::StoredAccount) -> AccountDto {
    AccountDto {
        id: a.id,
        name: a.account.name,
        account_type: a.account.account_type.as_str().to_string(),
        starting_balance: a.starting_balance.to_string(),
        current_balance: a.current_balance.to_string(),
        institution: a.institution,
        mask: a.mask,
        interest_rate: a.interest_rate.map(|r| r.to_string()),
        excluded_from_debt_payoff: a.excluded_from_debt_payoff,
        member_id: a.member_id,
        member_name: a.member_name,
        checkpoint_date: a.checkpoint_date.map(|d| d.to_string()),
        fixed_checkpoint_date: a.fixed_checkpoint_date.map(|d| d.to_string()),
        icon_key: a.icon_key,
        import_flip_signs: a.import_flip_signs,
        hidden: a.hidden,
    }
}

#[tauri::command]
pub fn set_account_interest_rate(id: i64, rate: Option<String>, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    let rate = rate.map(|r| parse_amount(&r)).transpose()?;
    if phone::plan(&state, on(PlanOp::AccountRate, PlanRole::Account, id).maybe("rate", rate))?.is_some() {
        return Ok(());
    }
    state.store.set_account_interest_rate(id, rate).map_err(|e| e.to_string())
}

/// Hides or shows an account — see `Store::set_account_hidden`. Nothing about its money changes.
#[tauri::command]
pub fn set_account_hidden(id: i64, hidden: bool, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    if phone::plan(&state, on(PlanOp::AccountHidden, PlanRole::Account, id).set("hidden", hidden))?.is_some() {
        return Ok(());
    }
    state.store.set_account_hidden(id, hidden).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_account_excluded_from_debt_payoff(id: i64, excluded: bool, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    if phone::plan(&state, on(PlanOp::AccountDebtPayoff, PlanRole::Account, id).set("excluded", excluded))?.is_some() {
        return Ok(());
    }
    state.store.set_account_excluded_from_debt_payoff(id, excluded).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_account_details(id: i64, institution: Option<String>, mask: Option<String>, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    if phone::plan(
        &state,
        on(PlanOp::AccountDetails, PlanRole::Account, id)
            .maybe("institution", institution.as_deref())
            .maybe("mask", mask.as_deref()),
    )?
    .is_some()
    {
        return Ok(());
    }
    state
        .store
        .set_account_details(id, institution.as_deref(), mask.as_deref())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_account_starting_balance(id: i64, balance: String, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    let balance = parse_amount(&balance)?;
    if phone::plan(&state, on(PlanOp::AccountStartingBalance, PlanRole::Account, id).set("balance", balance))?.is_some() {
        return Ok(());
    }
    state.store.set_account_starting_balance(id, balance).map_err(|e| e.to_string())
}

/// Corrects an account's current balance as of today, without touching any
/// existing transaction — see `Store::set_account_balance_override`.
#[tauri::command]
pub fn set_account_balance_override(id: i64, balance: String, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    let balance = parse_amount(&balance)?;
    let today = chrono::Local::now().date_naive();
    if phone::plan(
        &state,
        on(PlanOp::AccountBalanceOverride, PlanRole::Account, id)
            .set("balance", balance)
            .set("date", today),
    )?
    .is_some()
    {
        return Ok(());
    }
    state.store.set_account_balance_override(id, balance, today).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_account_type(id: i64, account_type: String, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    let account_type = AccountType::parse(&account_type).unwrap_or(AccountType::Other);
    if phone::plan(&state, on(PlanOp::AccountType, PlanRole::Account, id).set("type", account_type.as_str()))?.is_some() {
        return Ok(());
    }
    state.store.update_account_type(id, account_type).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_account_icon(id: i64, icon_key: Option<String>, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    crate::icon_keys::check_icon_key(icon_key.as_deref())?;
    let state = state.lock()?;
    if phone::plan(&state, on(PlanOp::AccountIcon, PlanRole::Account, id).maybe("icon", icon_key.as_deref()))?.is_some() {
        return Ok(());
    }
    state.store.set_account_icon(id, icon_key.as_deref()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_account(id: i64, state: tauri::State<AppStateHandle>) -> Result<usize, String> {
    let state = state.lock()?;
    let removed = state.store.transaction_count_for_account(id).map_err(|e| e.to_string())?;
    if phone::plan(&state, on(PlanOp::AccountDelete, PlanRole::Account, id))?.is_some() {
        return Ok(removed);
    }
    state.store.delete_account(id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_account_member(id: i64, member_id: Option<i64>, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    let mut change = on(PlanOp::AccountMember, PlanRole::Account, id);
    if let Some(member) = member_id {
        change = change.with(PlanRole::Member, member);
    }
    if phone::plan(&state, change)?.is_some() {
        return Ok(());
    }
    state.store.set_account_member(id, member_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_family_member(name: String, state: tauri::State<AppStateHandle>) -> Result<i64, String> {
    let state = state.lock()?;
    if let Some(id) = phone::plan(&state, PlanAction::new(PlanOp::MemberCreate).set("name", &name))? {
        return Ok(id);
    }
    state.store.create_family_member(&name).map_err(|e| {
        let msg = e.to_string();
        if msg.contains("UNIQUE constraint failed") {
            format!("A family member named '{name}' already exists.")
        } else {
            msg
        }
    })
}

#[tauri::command]
pub fn list_family_members(state: tauri::State<AppStateHandle>) -> Result<Vec<FamilyMemberDto>, String> {
    let state = state.lock()?;
    let members = state.store.list_family_members().map_err(|e| e.to_string())?;
    Ok(members.into_iter().map(|m| FamilyMemberDto { id: m.id, name: m.name }).collect())
}

#[tauri::command]
pub fn rename_family_member(id: i64, new_name: String, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    if phone::plan(&state, on(PlanOp::MemberRename, PlanRole::Member, id).set("name", &new_name))?.is_some() {
        return Ok(());
    }
    state.store.rename_family_member(id, &new_name).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_family_member(id: i64, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    if phone::plan(&state, on(PlanOp::MemberDelete, PlanRole::Member, id))?.is_some() {
        return Ok(());
    }
    state.store.delete_family_member(id).map_err(|e| e.to_string())
}

#[derive(Serialize)]
pub struct BalancePointDto {
    pub date: String,
    pub balance: String,
}

/// An account's balance at each of the last `months` month-ends, ending with
/// today — see `Store::account_balance_history`.
#[tauri::command]
pub fn account_balance_history(account_id: i64, months: u32, state: tauri::State<AppStateHandle>) -> Result<Vec<BalancePointDto>, String> {
    let state = state.lock()?;
    let today = chrono::Local::now().date_naive();
    let history = state
        .store
        .account_balance_history(account_id, today, months)
        .map_err(|e| e.to_string())?;
    Ok(history
        .into_iter()
        .map(|(date, balance)| BalancePointDto {
            date: date.to_string(),
            balance: balance.to_string(),
        })
        .collect())
}

#[derive(Serialize)]
pub struct AccountTransactionDto {
    pub payment_source_id: Option<i64>,
    pub payment_source_account_id: Option<i64>,
    pub payment_source_account_name: Option<String>,
    pub payment_source_date: Option<String>,
    pub id: i64,
    pub date: String,
    pub description: String,
    pub amount: String,
    pub category: Option<String>,
    pub cleared: bool,
}

fn account_transaction_dtos(rows: Vec<budget_core::store::AccountTransaction>) -> Vec<AccountTransactionDto> {
    rows.into_iter()
        .map(|t| AccountTransactionDto {
            payment_source_id: t.payment_source_id,
            payment_source_account_id: t.payment_source_account_id,
            payment_source_account_name: t.payment_source_account_name,
            payment_source_date: t.payment_source_date.map(|date| date.to_string()),
            id: t.id,
            date: t.date.to_string(),
            description: t.description,
            amount: t.amount.to_string(),
            category: t.category,
            cleared: t.cleared,
        })
        .collect()
}

#[tauri::command]
pub fn list_account_transactions(account_id: i64, limit: usize, state: tauri::State<AppStateHandle>) -> Result<Vec<AccountTransactionDto>, String> {
    let state = state.lock()?;
    let rows = state.store.list_account_transactions(account_id, limit).map_err(|e| e.to_string())?;
    Ok(account_transaction_dtos(rows))
}

/// The transactions to tick through for a statement ending `statement_date` —
/// see `Store::reconcile_candidates`.
#[tauri::command]
pub fn reconcile_candidates(
    account_id: i64,
    statement_date: String,
    state: tauri::State<AppStateHandle>,
) -> Result<Vec<AccountTransactionDto>, String> {
    let state = state.lock()?;
    let date = parse_date(&statement_date)?;
    let rows = state.store.reconcile_candidates(account_id, date).map_err(|e| e.to_string())?;
    Ok(account_transaction_dtos(rows))
}

#[tauri::command]
pub fn set_transactions_cleared(ids: Vec<i64>, cleared: bool, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    if phone::edit(&state, &ids, || TransactionPatch {
        cleared: Some(cleared),
        ..Default::default()
    })?
    .is_some()
    {
        return Ok(());
    }
    state.store.set_transactions_cleared(&ids, cleared).map_err(|e| e.to_string())
}

#[derive(Serialize)]
pub struct ReconcileStatusDto {
    pub starting_point: Option<String>,
    pub needs_starting_balance: bool,
    pub ticked_change: String,
    pub ticked_count: usize,
    pub difference: Option<String>,
}

fn optional_amount(value: Option<String>) -> Result<Option<Decimal>, String> {
    value.filter(|v| !v.trim().is_empty()).map(|v| parse_amount(&v)).transpose()
}

/// The balance check for the statement ending `statement_date`: it picks up from the last
/// reconciliation on or before that date, so an older month reconciled late still starts from the
/// month before it. Without an ending balance (the page asking where a statement picks up from, before
/// the person has typed it) there is no difference yet.
#[tauri::command]
pub fn reconcile_status(
    account_id: i64,
    statement_date: String,
    statement_start: Option<String>,
    statement_end: Option<String>,
    state: tauri::State<AppStateHandle>,
) -> Result<ReconcileStatusDto, String> {
    let state = state.lock()?;
    reconcile_status_for(&state, account_id, &statement_date, statement_start.as_deref(), statement_end.as_deref())
}

fn reconcile_status_for(
    state: &AppState,
    account_id: i64,
    statement_date: &str,
    statement_start: Option<&str>,
    statement_end: Option<&str>,
) -> Result<ReconcileStatusDto, String> {
    let as_of = parse_date(statement_date)?;
    let end = optional_amount(statement_end.map(str::to_string))?;
    let status = state
        .store
        .reconcile_status(
            account_id,
            as_of,
            optional_amount(statement_start.map(str::to_string))?,
            end.unwrap_or_default(),
        )
        .map_err(|e| e.to_string())?;
    Ok(ReconcileStatusDto {
        starting_point: status.starting_point.map(|d| d.to_string()),
        needs_starting_balance: status.needs_starting_balance,
        ticked_change: status.ticked_change.to_string(),
        ticked_count: status.ticked_count,
        difference: end.and(status.difference).map(|d| d.to_string()),
    })
}

/// Records the reconciliation if it balances; `false` means it didn't and nothing was recorded.
#[tauri::command]
pub fn finish_reconciliation(
    account_id: i64,
    period_start: Option<String>,
    statement_date: String,
    statement_start: Option<String>,
    statement_end: String,
    state: tauri::State<AppStateHandle>,
) -> Result<bool, String> {
    let state = state.lock()?;
    let req = budget_core::store::FinishReconciliation {
        account_id,
        period_start: period_start.filter(|p| !p.is_empty()).map(|p| parse_date(&p)).transpose()?,
        statement_date: parse_date(&statement_date)?,
        statement_start: optional_amount(statement_start)?,
        statement_end: parse_amount(&statement_end)?,
        source: budget_core::store::ReconcileSource::Manual,
    };
    if let Some(finished) = phone::reconcile(&state, &req)? {
        return Ok(finished);
    }
    state
        .store
        .finish_reconciliation(&req, chrono::Local::now().naive_local())
        .map(|id| id.is_some())
        .map_err(|e| e.to_string())
}

#[derive(Serialize)]
pub struct LastReconciliationDto {
    /// When the account was last reconciled, by any kind of reconciliation (shown as "Last reconciled").
    pub statement_date: String,
    /// The ending balance of the last reconciliation that states one. An investment statement's record
    /// never does: it keeps the statement's total value (or 0), which is not a balance.
    pub statement_balance: Option<String>,
}

#[tauri::command]
pub fn last_reconciliation(account_id: i64, state: tauri::State<AppStateHandle>) -> Result<Option<LastReconciliationDto>, String> {
    let state = state.lock()?;
    last_reconciliation_for(&state, account_id)
}

fn last_reconciliation_for(state: &AppState, account_id: i64) -> Result<Option<LastReconciliationDto>, String> {
    let last = state.store.last_reconciliation(account_id).map_err(|e| e.to_string())?;
    let balance = state.store.last_balance_reconciliation(account_id).map_err(|e| e.to_string())?;
    Ok(last.map(|(date, _)| LastReconciliationDto {
        statement_date: date.to_string(),
        statement_balance: balance.map(|(_, b)| b.to_string()),
    }))
}
