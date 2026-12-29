//! Commands: recurring bills and income, their matches and suggestions.

use super::phone_record::{self as phone, on};
use super::*;
use budget_core::store::sync::{PlanAction, PlanOp, PlanRole};

#[derive(Serialize)]
pub struct RecurringDto {
    pub id: i64,
    pub merchant: String,
    pub category: Option<String>,
    pub amount: String,
    pub cadence: String,
    pub anchor_date: String,
    pub next_date: String,
    pub account_id: Option<i64>,
    pub account_name: Option<String>,
    pub member_id: Option<i64>,
    pub member_name: Option<String>,
    pub status: String,
    pub trial_ends_on: Option<String>,
    pub notice_days: Option<u32>,
    pub remind_days: Option<u32>,
    pub cancel_url: Option<String>,
    pub note: Option<String>,
    pub cancel_confirmed_on: Option<String>,
    /// The next day by which a decision is needed, when the details give one.
    pub decide_by: Option<String>,
}

#[derive(Serialize)]
pub struct RecurringTotalsDto {
    pub monthly_expense: String,
    pub monthly_income: String,
    pub annual_expense: String,
    pub annual_income: String,
}

#[derive(Serialize)]
pub struct RecurringCandidateDto {
    pub merchant: String,
    pub category: Option<String>,
    pub amount: String,
    pub cadence: String,
    pub anchor_date: String,
    pub occurrence_count: usize,
}

#[tauri::command]
#[allow(clippy::too_many_arguments)] // recurring fields plus managed runtime/cache state
pub fn create_recurring(
    merchant: String,
    category: Option<String>,
    amount: String,
    cadence: String,
    anchor_date: String,
    account_id: Option<i64>,
    state: tauri::State<AppStateHandle>,
    paths: tauri::State<crate::config::AppPaths>,
    device: tauri::State<crate::device_settings::DeviceSettingsStore>,
) -> Result<i64, String> {
    let state = state.lock()?;
    let amount = parse_amount(&amount)?;
    let anchor_date = parse_date(&anchor_date)?;
    let mut change = PlanAction::new(PlanOp::BillCreate)
        .set("merchant", &merchant)
        .maybe("category", category.as_deref())
        .set("amount", amount)
        .set("cadence", &cadence)
        .set("anchor", anchor_date);
    if let Some(account) = account_id {
        change = change.with(PlanRole::Account, account);
    }
    if let Some(id) = phone::plan(&state, change)? {
        refresh_open_reminders(&state.store, &paths, &device);
        return Ok(id);
    }
    let result = state
        .store
        .create_recurring(&merchant, category.as_deref(), amount, &cadence, anchor_date, account_id)
        .map_err(|e| e.to_string())?;
    refresh_open_reminders(&state.store, &paths, &device);
    Ok(result)
}

#[tauri::command]
pub fn list_recurring(state: tauri::State<AppStateHandle>) -> Result<Vec<RecurringDto>, String> {
    let state = state.lock()?;
    let today = chrono::Local::now().date_naive();
    let items = state.store.list_recurring(today).map_err(|e| e.to_string())?;
    Ok(items
        .into_iter()
        .map(|r| RecurringDto {
            decide_by: budget_core::store::decide_by(&r, today).map(|d| d.to_string()),
            trial_ends_on: r.details.trial_ends_on.map(|d| d.to_string()),
            notice_days: r.details.notice_days,
            remind_days: r.details.remind_days,
            cancel_url: r.details.cancel_url,
            note: r.details.note,
            cancel_confirmed_on: r.cancel_confirmed_on.map(|d| d.to_string()),
            id: r.id,
            merchant: r.merchant,
            category: r.category,
            amount: r.amount.to_string(),
            cadence: r.cadence,
            anchor_date: r.anchor_date.to_string(),
            next_date: r.next_date.to_string(),
            account_id: r.account_id,
            account_name: r.account_name,
            member_id: r.member_id,
            member_name: r.member_name,
            status: r.status,
        })
        .collect())
}

#[tauri::command]
pub fn delete_recurring(
    id: i64,
    state: tauri::State<AppStateHandle>,
    paths: tauri::State<crate::config::AppPaths>,
    device: tauri::State<crate::device_settings::DeviceSettingsStore>,
) -> Result<(), String> {
    let state = state.lock()?;
    if phone::plan(&state, on(PlanOp::BillDelete, PlanRole::Bill, id))?.is_some() {
        refresh_open_reminders(&state.store, &paths, &device);
        return Ok(());
    }
    state.store.delete_recurring(id).map_err(|e| e.to_string())?;
    refresh_open_reminders(&state.store, &paths, &device);
    Ok(())
}

/// Trial, notice, reminder and cancel-page details, kept apart from the ordinary edit so it can't clear them.
#[tauri::command]
#[allow(clippy::too_many_arguments)] // the details plus managed runtime/cache state
pub fn set_recurring_details(
    id: i64,
    trial_ends_on: Option<String>,
    notice_days: Option<u32>,
    remind_days: Option<u32>,
    cancel_url: Option<String>,
    note: Option<String>,
    state: tauri::State<AppStateHandle>,
    paths: tauri::State<crate::config::AppPaths>,
    device: tauri::State<crate::device_settings::DeviceSettingsStore>,
) -> Result<(), String> {
    let text = |value: Option<String>| value.map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
    let details = budget_core::store::RecurringDetails {
        trial_ends_on: text(trial_ends_on).map(|d| parse_date(&d)).transpose()?,
        notice_days,
        remind_days,
        cancel_url: text(cancel_url),
        note: text(note),
    };
    let state = state.lock()?;
    let change = on(PlanOp::BillDetails, PlanRole::Bill, id)
        .maybe("trial", details.trial_ends_on)
        .maybe("notice", details.notice_days)
        .maybe("remind", details.remind_days)
        .maybe("url", details.cancel_url.as_deref())
        .maybe("note", details.note.as_deref());
    if phone::plan(&state, change)?.is_some() {
        refresh_open_reminders(&state.store, &paths, &device);
        return Ok(());
    }
    state.store.set_recurring_details(id, &details).map_err(|e| match e {
        budget_core::store::StoreError::InvalidParameterName(message) => message,
        other => other.to_string(),
    })?;
    refresh_open_reminders(&state.store, &paths, &device);
    Ok(())
}

#[tauri::command]
pub fn set_recurring_status(
    id: i64,
    status: String,
    state: tauri::State<AppStateHandle>,
    paths: tauri::State<crate::config::AppPaths>,
    device: tauri::State<crate::device_settings::DeviceSettingsStore>,
) -> Result<(), String> {
    let state = state.lock()?;
    if phone::plan(&state, on(PlanOp::BillStatus, PlanRole::Bill, id).set("status", &status))?.is_some() {
        refresh_open_reminders(&state.store, &paths, &device);
        return Ok(());
    }
    state.store.set_recurring_status(id, &status).map_err(|e| e.to_string())?;
    refresh_open_reminders(&state.store, &paths, &device);
    Ok(())
}

#[derive(Serialize)]
pub struct PriceChangeDto {
    pub from: String,
    pub to: String,
}

#[derive(Serialize)]
pub struct RecurringMatchDto {
    pub recurring_id: i64,
    pub state: String,
    pub last_due: Option<String>,
    pub last_paid_date: Option<String>,
    pub last_paid_amount: Option<String>,
    pub price_change: Option<PriceChangeDto>,
    pub charged_after_cancel: bool,
}

/// How every recurring item lines up with the charges actually posted — see
/// `Store::recurring_matches`.
#[tauri::command]
pub fn recurring_matches(state: tauri::State<AppStateHandle>) -> Result<Vec<RecurringMatchDto>, String> {
    let state = state.lock()?;
    let today = chrono::Local::now().date_naive();
    let matches = state.store.recurring_matches(today).map_err(|e| e.to_string())?;
    Ok(matches
        .into_iter()
        .map(|m| RecurringMatchDto {
            recurring_id: m.recurring_id,
            state: m.state,
            last_due: m.last_due.map(|d| d.to_string()),
            last_paid_date: m.last_paid_date.map(|d| d.to_string()),
            last_paid_amount: m.last_paid_amount.map(|a| a.to_string()),
            price_change: m.price_change.map(|c| PriceChangeDto {
                from: c.from.to_string(),
                to: c.to.to_string(),
            }),
            charged_after_cancel: m.charged_after_cancel,
        })
        .collect())
}

#[tauri::command]
pub fn recurring_totals(state: tauri::State<AppStateHandle>) -> Result<RecurringTotalsDto, String> {
    let state = state.lock()?;
    let totals = state.store.recurring_totals().map_err(|e| e.to_string())?;
    Ok(RecurringTotalsDto {
        monthly_expense: totals.monthly_expense.to_string(),
        monthly_income: totals.monthly_income.to_string(),
        annual_expense: totals.annual_expense.to_string(),
        annual_income: totals.annual_income.to_string(),
    })
}

#[tauri::command]
// Same reasoning as `create_bucket` above — mirrors `Store::update_recurring`.
#[allow(clippy::too_many_arguments)]
pub fn update_recurring(
    id: i64,
    merchant: String,
    category: Option<String>,
    amount: String,
    cadence: String,
    anchor_date: String,
    account_id: Option<i64>,
    state: tauri::State<AppStateHandle>,
    paths: tauri::State<crate::config::AppPaths>,
    device: tauri::State<crate::device_settings::DeviceSettingsStore>,
) -> Result<(), String> {
    let state = state.lock()?;
    let amount = parse_amount(&amount)?;
    let anchor_date = parse_date(&anchor_date)?;
    let mut change = on(PlanOp::BillUpdate, PlanRole::Bill, id)
        .set("merchant", &merchant)
        .maybe("category", category.as_deref())
        .set("amount", amount)
        .set("cadence", &cadence)
        .set("anchor", anchor_date);
    if let Some(account) = account_id {
        change = change.with(PlanRole::Account, account);
    }
    if phone::plan(&state, change)?.is_some() {
        refresh_open_reminders(&state.store, &paths, &device);
        return Ok(());
    }
    state
        .store
        .update_recurring(id, &merchant, category.as_deref(), amount, &cadence, anchor_date, account_id)
        .map_err(|e| e.to_string())?;
    refresh_open_reminders(&state.store, &paths, &device);
    Ok(())
}

#[tauri::command]
pub fn set_recurring_member(
    id: i64,
    member_id: Option<i64>,
    state: tauri::State<AppStateHandle>,
    paths: tauri::State<crate::config::AppPaths>,
    device: tauri::State<crate::device_settings::DeviceSettingsStore>,
) -> Result<(), String> {
    let state = state.lock()?;
    let mut change = on(PlanOp::BillMember, PlanRole::Bill, id);
    if let Some(member) = member_id {
        change = change.with(PlanRole::Member, member);
    }
    if phone::plan(&state, change)?.is_some() {
        refresh_open_reminders(&state.store, &paths, &device);
        return Ok(());
    }
    state.store.set_recurring_member(id, member_id).map_err(|e| e.to_string())?;
    refresh_open_reminders(&state.store, &paths, &device);
    Ok(())
}

#[tauri::command]
pub fn list_recurring_candidates(state: tauri::State<AppStateHandle>) -> Result<Vec<RecurringCandidateDto>, String> {
    let state = state.lock()?;
    let today = chrono::Local::now().date_naive();
    let candidates = state.store.detect_recurring_candidates(today).map_err(|e| e.to_string())?;
    Ok(candidates
        .into_iter()
        .map(|c| RecurringCandidateDto {
            merchant: c.merchant,
            category: c.category,
            amount: c.amount.to_string(),
            cadence: c.cadence,
            anchor_date: c.anchor_date.to_string(),
            occurrence_count: c.occurrence_count,
        })
        .collect())
}

#[tauri::command]
pub fn dismiss_recurring_candidate(merchant: String, amount: String, cadence: String, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    let amount = parse_amount(&amount)?;
    if phone::plan(
        &state,
        PlanAction::new(PlanOp::BillDismissCandidate)
            .set("merchant", &merchant)
            .set("amount", amount)
            .set("cadence", &cadence),
    )?
    .is_some()
    {
        return Ok(());
    }
    state
        .store
        .dismiss_recurring_candidate(&merchant, amount, &cadence)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn dismiss_recurring_price_change(id: i64, from: String, to: String, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    if phone::plan(&state, on(PlanOp::BillDismissPrice, PlanRole::Bill, id).set("from", &from).set("to", &to))?.is_some() {
        return Ok(());
    }
    state
        .store
        .dismiss_recurring_price_change(id, parse_amount(&from)?, parse_amount(&to)?)
        .map_err(|e| e.to_string())
}
