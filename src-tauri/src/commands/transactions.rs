//! Commands: the ledger — listing, editing, splitting, tagging, transfers, bulk changes and review flags.

use super::phone_record::{self as phone, on};
use super::*;
use budget_core::store::sync::{FieldChange, PlanAction, PlanOp, PlanRole, TransactionPatch};

#[derive(Serialize)]
pub struct TransactionDto {
    pub id: i64,
    /// The other leg's id when this is one half of a linked transfer.
    pub transfer_counterpart_id: Option<i64>,
    pub date: String,
    pub description: String,
    pub amount: String,
    pub category: Option<String>,
    pub category_source: Option<String>,
    pub confidence: Option<f64>,
    pub account_id: i64,
    pub account_name: String,
    pub applied_to_debt: Option<AppliedDebtPaymentDto>,
    pub principal_amount: Option<String>,
    pub split_count: i64,
    pub tags: Vec<String>,
    pub member_id: Option<i64>,
    pub member_name: Option<String>,
    pub notes: Option<String>,
    pub excluded_from_budget: bool,
}

#[derive(Serialize)]
pub struct AppliedDebtPaymentDto {
    pub date: String,
    pub debt_account_id: i64,
    pub debt_account_name: String,
    pub amount: String,
}

#[derive(Serialize)]
pub struct TransactionSplitDto {
    pub id: i64,
    pub category: Option<String>,
    pub amount: String,
    pub note: Option<String>,
}

#[derive(Serialize)]
pub struct Stats {
    pub total: usize,
    pub auto_categorized: usize,
    pub user_confirmed: usize,
    pub uncategorized: usize,
}

/// Re-runs categorization over whatever's still Uncategorized right now —
/// the manual "try again" for the Transactions tab's "Categorize uncategorized"
/// button, using whatever rules/classifier training exist at this moment
/// (which may have improved since these rows were first imported, e.g.
/// after the user has corrected enough similar transactions by hand).
/// Returns the ids of the rows it categorized, so the UI can show the user
/// exactly those rows to review and correct.
#[tauri::command]
pub fn recategorize_uncategorized(state: tauri::State<AppStateHandle>) -> Result<Vec<i64>, String> {
    let mut state = state.lock()?;
    // On a phone the computer does the guessing, at sync.
    if phone::plan(&state, PlanAction::new(PlanOp::Categorize))?.is_some() {
        return Ok(Vec::new());
    }
    categorize_uncategorized(&mut state)
}

#[derive(Serialize)]
pub struct FlipSignsDto {
    pub flipped: usize,
    pub account_ids: Vec<i64>,
}

/// The Transactions tab's "Flip signs…" bulk action: see `Store::flip_transaction_signs`. A refusal (a
/// linked transfer or applied debt payment in the selection) comes back as an error that says what to do.
#[tauri::command]
pub fn flip_transaction_signs(ids: Vec<i64>, state: tauri::State<AppStateHandle>) -> Result<FlipSignsDto, String> {
    let state = state.lock()?;
    if let Some((flipped, account_ids)) = phone::flip_signs(&state, &ids)? {
        return Ok(FlipSignsDto { flipped, account_ids });
    }
    let summary = state.store.flip_transaction_signs(&ids).map_err(|e| e.to_string())?;
    Ok(FlipSignsDto {
        flipped: summary.flipped,
        account_ids: summary.account_ids,
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveRevisionDto {
    local: u64,
    external: u64,
}

/// A balance the person entered, or chose to keep, for one account of a move that needs balances confirmed.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveBalanceInputDto {
    account_id: i64,
    #[serde(default)]
    keep: bool,
    value: Option<String>,
}

fn balance_inputs(balances: Option<Vec<MoveBalanceInputDto>>) -> Vec<budget_core::store::BalanceInput> {
    balances
        .unwrap_or_default()
        .into_iter()
        .map(|b| budget_core::store::BalanceInput {
            account_id: b.account_id,
            keep: b.keep,
            value: b.value,
        })
        .collect()
}

/// What `preview_transaction_account_move` returns: the whole plan for a move, from one consistent read.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MovePreviewDto {
    contract_version: u8,
    revision: MoveRevisionDto,
    preview: budget_core::store::MovePreview,
}

/// What `move_transactions_to_account` returns. `status` is "moved", "nothing_to_move", "stale_preview" or
/// "blocked"; only "moved" changed anything.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveResultDto {
    contract_version: u8,
    status: &'static str,
    moved_ids: Vec<i64>,
    moved_count: usize,
    already_there_ids: Vec<i64>,
    already_there_count: usize,
    affected_account_ids: Vec<i64>,
    blockers: Vec<budget_core::store::MoveBlocker>,
    /// "automatic" or "confirmation" (see `MovePreview::mode`); "automatic" when nothing was moved.
    mode: &'static str,
    operation_id: Option<String>,
    /// True when this is the first answer re-read for a request that had already been applied.
    replayed: bool,
    corrected_checkpoints: usize,
    confirmed_account_ids: Vec<i64>,
    revision: MoveRevisionDto,
}

/// Reads what moving the selected transactions to another account would do, without changing anything.
/// The Transactions tab's "Move to account" review dialog shows it and asks for confirmation.
#[tauri::command]
pub fn preview_transaction_account_move(
    ids: Vec<i64>,
    destination_account_id: i64,
    balances: Option<Vec<MoveBalanceInputDto>>,
    state: tauri::State<AppStateHandle>,
) -> Result<MovePreviewDto, String> {
    preview_account_move(
        &state,
        &ids,
        destination_account_id,
        chrono::Local::now().date_naive(),
        &balance_inputs(balances),
    )
}

/// The preview command's work, against the runtime so a request from a closed, locked or replaced profile
/// session is refused before any financial row is read.
pub(crate) fn preview_account_move(
    runtime: &AppStateHandle,
    ids: &[i64],
    destination_account_id: i64,
    today: chrono::NaiveDate,
    balances: &[budget_core::store::BalanceInput],
) -> Result<MovePreviewDto, String> {
    let state = runtime.lock()?;
    let preview = state
        .store
        .preview_account_move_with(ids, destination_account_id, today, balances)
        .map_err(|e| e.to_string())?;
    let (local, external) = state.store.read_revision().map_err(|e| e.to_string())?;
    Ok(MovePreviewDto {
        contract_version: 2,
        revision: MoveRevisionDto { local, external },
        preview,
    })
}

/// Moves the reviewed transactions to the destination in one atomic step. It re-checks everything inside the
/// write and refuses ("stale_preview" or "blocked", nothing changed) if the plan the person reviewed is no longer
/// the plan. Never retried by the app: a failed or uncertain call is reloaded and reviewed again.
#[tauri::command]
pub fn move_transactions_to_account(
    ids: Vec<i64>,
    destination_account_id: i64,
    expected_preview_token: String,
    operation_id: String,
    balances: Option<Vec<MoveBalanceInputDto>>,
    state: tauri::State<AppStateHandle>,
) -> Result<MoveResultDto, String> {
    let today = chrono::Local::now().date_naive();
    let balances = balance_inputs(balances);
    {
        let guard = state.lock()?;
        if phone::records(&guard)? {
            return record_account_move(
                &guard,
                &ids,
                destination_account_id,
                &expected_preview_token,
                today,
                &operation_id,
                &balances,
                phone::account_move,
            );
        }
    }
    commit_account_move(
        &state,
        &ids,
        destination_account_id,
        &expected_preview_token,
        today,
        &operation_id,
        &balances,
    )
}

type RecordMove = fn(&AppState, &[i64], i64, &str, &[budget_core::store::BalanceInput]) -> Result<Option<()>, String>;

/// `commit_account_move` for a phone: the same answers, with the move recorded for the computer.
#[allow(clippy::too_many_arguments)]
pub(super) fn record_account_move(
    state: &AppState,
    ids: &[i64],
    destination: i64,
    expected_token: &str,
    today: chrono::NaiveDate,
    operation_id: &str,
    balances: &[budget_core::store::BalanceInput],
    record: RecordMove,
) -> Result<MoveResultDto, String> {
    let not_applied = |e: String| format!("MOVE_NOT_APPLIED: {e}");
    let revision = || {
        let (local, external) = state.store.read_revision().unwrap_or((0, 0));
        MoveRevisionDto { local, external }
    };
    let done = |status: &'static str, already: usize, blockers| MoveResultDto {
        contract_version: 2,
        status,
        moved_ids: Vec::new(),
        moved_count: 0,
        already_there_ids: Vec::new(),
        already_there_count: already,
        affected_account_ids: Vec::new(),
        blockers,
        mode: "automatic",
        operation_id: None,
        replayed: false,
        corrected_checkpoints: 0,
        confirmed_account_ids: Vec::new(),
        revision: revision(),
    };
    let moved = |replayed: bool| -> Result<Option<MoveResultDto>, String> {
        let record = state.store.get_account_move(operation_id).map_err(|e| e.to_string())?;
        Ok(record.map(|record| MoveResultDto {
            moved_count: record.moved_ids.len(),
            moved_ids: record.moved_ids,
            affected_account_ids: record.affected_account_ids,
            mode: record.mode,
            operation_id: Some(record.operation_id),
            replayed,
            corrected_checkpoints: record.corrected_checkpoints,
            confirmed_account_ids: record.confirmed_account_ids,
            ..done("moved", 0, Vec::new())
        }))
    };
    // Asked again after a lost reply.
    if let Some(first) = moved(true)? {
        return Ok(first);
    }
    let preview = state
        .store
        .preview_account_move_with(ids, destination, today, balances)
        .map_err(|e| not_applied(e.to_string()))?;
    if preview.token != expected_token {
        return Ok(done("stale_preview", 0, Vec::new()));
    }
    if preview.effective_count == 0 {
        return Ok(done("nothing_to_move", preview.already_there_count, Vec::new()));
    }
    if !preview.can_commit {
        return Ok(done("blocked", 0, preview.blockers));
    }
    record(state, ids, destination, operation_id, balances).map_err(not_applied)?;
    moved(false)?.ok_or_else(|| "The move was saved but couldn't be read back.".to_string())
}

pub(crate) fn commit_account_move(
    runtime: &AppStateHandle,
    ids: &[i64],
    destination_account_id: i64,
    expected_preview_token: &str,
    today: chrono::NaiveDate,
    operation_id: &str,
    balances: &[budget_core::store::BalanceInput],
) -> Result<MoveResultDto, String> {
    use budget_core::store::MoveOutcome;
    let state = runtime.lock()?;
    let outcome = state
        .store
        .commit_account_move(&budget_core::store::MoveRequest {
            ids,
            destination: destination_account_id,
            expected_token: expected_preview_token,
            today,
            operation_id,
            balances,
        })
        // Everything the store refuses has been rolled back; the prefix lets the page tell that apart from a reply it never got.
        .map_err(|e| format!("MOVE_NOT_APPLIED: {e}"))?;
    // The move is already committed: a failed revision read must not turn it into an error.
    let (local, external) = state.store.read_revision().unwrap_or((0, 0));
    let revision = MoveRevisionDto { local, external };
    let empty = |status: &'static str, blockers| MoveResultDto {
        contract_version: 2,
        status,
        moved_ids: Vec::new(),
        moved_count: 0,
        already_there_ids: Vec::new(),
        already_there_count: 0,
        affected_account_ids: Vec::new(),
        blockers,
        mode: "automatic",
        operation_id: None,
        replayed: false,
        corrected_checkpoints: 0,
        confirmed_account_ids: Vec::new(),
        revision: MoveRevisionDto { local, external },
    };
    Ok(match outcome {
        MoveOutcome::Moved(summary) => MoveResultDto {
            contract_version: 2,
            status: "moved",
            moved_count: summary.moved_ids.len(),
            moved_ids: summary.moved_ids,
            already_there_count: summary.already_there_ids.len(),
            already_there_ids: summary.already_there_ids,
            affected_account_ids: summary.affected_account_ids,
            blockers: Vec::new(),
            mode: summary.mode,
            operation_id: summary.operation_id,
            replayed: summary.replayed,
            corrected_checkpoints: summary.corrected_checkpoints,
            confirmed_account_ids: summary.confirmed_account_ids,
            revision,
        },
        MoveOutcome::NothingToMove(summary) => MoveResultDto {
            already_there_count: summary.already_there_ids.len(),
            already_there_ids: summary.already_there_ids,
            ..empty("nothing_to_move", Vec::new())
        },
        MoveOutcome::StalePreview => empty("stale_preview", Vec::new()),
        MoveOutcome::Blocked(blockers) => empty("blocked", blockers),
        MoveOutcome::OperationConflict => empty("operation_conflict", Vec::new()),
    })
}

/// What `get_transaction_account_move` returns: the audit record of one earlier move, or nothing.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveRecordDto {
    contract_version: u8,
    record: Option<budget_core::store::AccountMoveRecord>,
}

/// Looks up what became of a move request by its operation id. The page uses this after a reply it never got, to
/// learn whether the move was applied, without sending a second move.
#[tauri::command]
pub fn get_transaction_account_move(operation_id: String, state: tauri::State<AppStateHandle>) -> Result<MoveRecordDto, String> {
    let state = state.lock()?;
    let record = state.store.get_account_move(&operation_id).map_err(|e| e.to_string())?;
    Ok(MoveRecordDto { contract_version: 2, record })
}

/// The moves made in this profile, newest first: what moved, how the balances were settled and what they became.
#[tauri::command]
pub fn list_transaction_account_moves(
    limit: Option<usize>,
    state: tauri::State<AppStateHandle>,
) -> Result<Vec<budget_core::store::AccountMoveRecord>, String> {
    let state = state.lock()?;
    state.store.list_account_moves(limit.unwrap_or(50).min(200)).map_err(|e| e.to_string())
}

#[derive(serde::Serialize)]
pub struct PayeeSuggestionDto {
    pub description: String,
    pub category: Option<String>,
}

/// Past payees for the "Add transaction" description box, most used first.
#[tauri::command]
pub fn payee_suggestions(state: tauri::State<AppStateHandle>) -> Result<Vec<PayeeSuggestionDto>, String> {
    let state = state.lock()?;
    let payees = state.store.payee_suggestions().map_err(|e| e.to_string())?;
    Ok(payees
        .into_iter()
        .map(|p| PayeeSuggestionDto {
            description: p.description,
            category: p.category,
        })
        .collect())
}

/// Adds one transaction directly, without a file import — the Transactions
/// tab's "Add transaction…" form. Uses `Store::create_transaction` (which reuses
/// `save_transactions`' own insert path), so fingerprinting and the
/// account's default-member assignment stay identical to an imported row.
/// Leaving `category` empty runs it through the same
/// `categorize_uncategorized` pass `commit_import` already uses above, so
/// an un-categorized manual entry gets auto-categorized the same way an
/// imported row would; passing one skips that guesswork entirely.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn create_manual_transaction(
    account_id: i64,
    date: String,
    description: String,
    amount: String,
    category: Option<String>,
    member_id: Option<i64>,
    notes: Option<String>,
    state: tauri::State<AppStateHandle>,
) -> Result<i64, String> {
    let mut state = state.lock()?;
    let date = parse_date(&date)?;
    let amount = parse_amount(&amount)?;
    let category = category.filter(|c| !c.trim().is_empty());
    let has_category = category.is_some();
    let tx = budget_core::models::Transaction {
        date,
        description: description.trim().to_string(),
        amount,
        category,
    };
    if let Some(id) = phone::create_transaction(
        &state,
        account_id,
        tx.date,
        &tx.description,
        tx.amount,
        tx.category.clone(),
        member_id,
        notes.clone(),
    )? {
        return Ok(id);
    }
    let id = state
        .store
        .create_transaction(account_id, &tx, notes.as_deref())
        .map_err(|e| e.to_string())?;
    if !has_category {
        categorize_uncategorized(&mut state)?;
    }
    if let Some(member_id) = member_id {
        state.store.set_transaction_member(id, Some(member_id)).map_err(|e| e.to_string())?;
    }
    // (When the switch is on, an entry that completes a transfer is linked now;
    // the app finds out from the review list.)
    state.store.auto_link_transfers_if_enabled().map_err(|e| e.to_string())?;
    Ok(id)
}

pub(super) fn transaction_dto(s: budget_core::store::StoredTransaction) -> TransactionDto {
    TransactionDto {
        id: s.id,
        transfer_counterpart_id: s.transfer_counterpart_id,
        date: s.transaction.date.to_string(),
        description: s.transaction.description,
        amount: s.transaction.amount.to_string(),
        category: s.transaction.category,
        category_source: s.category_source.map(CategorySource::as_str).map(str::to_string),
        confidence: s.confidence,
        account_id: s.account_id,
        account_name: s.account_name,
        applied_to_debt: s.applied_to_debt.map(|d| AppliedDebtPaymentDto {
            date: d.date.to_string(),
            debt_account_id: d.debt_account_id,
            debt_account_name: d.debt_account_name,
            amount: d.amount.to_string(),
        }),
        principal_amount: s.principal_amount.map(|a| a.to_string()),
        split_count: s.split_count,
        tags: s.tags,
        member_id: s.member_id,
        member_name: s.member_name,
        notes: s.notes,
        excluded_from_budget: s.excluded_from_budget,
    }
}

#[tauri::command]
pub fn list_transactions(state: tauri::State<AppStateHandle>) -> Result<Vec<TransactionDto>, String> {
    let state = state.lock()?;
    let stored = state.store.all_transactions().map_err(|e| e.to_string())?;
    Ok(stored.into_iter().map(transaction_dto).collect())
}

/// The listed transactions as `list_transactions` shows them (gone or unknown ids are left out) — what
/// the page re-reads after editing a few rows, instead of every transaction.
#[tauri::command]
pub fn list_transactions_by_ids(ids: Vec<i64>, state: tauri::State<AppStateHandle>) -> Result<Vec<TransactionDto>, String> {
    let state = state.lock()?;
    let stored = state.store.transactions_by_ids(&ids).map_err(|e| e.to_string())?;
    Ok(stored.into_iter().map(transaction_dto).collect())
}

#[derive(Serialize, Deserialize, Clone, Copy)]
pub struct TransferCandidateDto {
    pub out_id: i64,
    pub in_id: i64,
}

/// Pairs of transactions that look like the two legs of one transfer
/// between the user's own accounts (equal amounts, opposite directions,
/// different accounts, within 3 days) and aren't linked yet.
#[tauri::command]
pub fn list_transfer_candidates(state: tauri::State<AppStateHandle>) -> Result<Vec<TransferCandidateDto>, String> {
    let state = state.lock()?;
    let candidates = state.store.transfer_candidates().map_err(|e| e.to_string())?;
    Ok(candidates
        .into_iter()
        .map(|c| TransferCandidateDto {
            out_id: c.out_id,
            in_id: c.in_id,
        })
        .collect())
}

/// Transfer pairs the app linked on its own (the Settings switch) that no one
/// has marked "looks right" yet — the review report. Each pair is identified by
/// its outgoing leg.
#[tauri::command]
pub fn list_auto_linked_transfers(state: tauri::State<AppStateHandle>) -> Result<Vec<TransferCandidateDto>, String> {
    let state = state.lock()?;
    let linked = state.store.auto_linked_transfers_to_review().map_err(|e| e.to_string())?;
    Ok(linked
        .into_iter()
        .map(|c| TransferCandidateDto {
            out_id: c.out_id,
            in_id: c.in_id,
        })
        .collect())
}

/// "Looks right": takes the given automatic links (by outgoing leg) off the
/// review list. The links stay. Returns how many were marked.
#[tauri::command]
pub fn mark_auto_links_reviewed(out_ids: Vec<i64>, state: tauri::State<AppStateHandle>) -> Result<usize, String> {
    let state = state.lock()?;
    let mut change = PlanAction::new(PlanOp::TransferReviewed);
    for &out in &out_ids {
        change = change.with(PlanRole::Transaction, out);
    }
    if phone::plan(&state, change)?.is_some() {
        return Ok(out_ids.len());
    }
    state.store.mark_transfer_links_reviewed(&out_ids).map_err(|e| e.to_string())
}

/// The complete current set of possible transfer pairs, including
/// alternates hidden by `list_transfer_candidates`' one-match-per-transaction
/// reduction — what "Dismiss all" dismisses, so it really clears the list.
#[tauri::command]
pub fn list_all_transfer_candidate_pairs(state: tauri::State<AppStateHandle>) -> Result<Vec<TransferCandidateDto>, String> {
    let state = state.lock()?;
    let pairs = state.store.list_all_transfer_candidate_pairs().map_err(|e| e.to_string())?;
    Ok(pairs
        .into_iter()
        .map(|c| TransferCandidateDto {
            out_id: c.out_id,
            in_id: c.in_id,
        })
        .collect())
}

/// Tells Vault Spend to stop suggesting these exact pairs as transfers.
/// Never touches either transaction's data or totals. Returns only the
/// pairs newly dismissed (already-dismissed pairs in the batch are
/// omitted), for the frontend's Undo to restore exactly those.
#[tauri::command]
pub fn dismiss_transfer_candidates(
    pairs: Vec<TransferCandidateDto>,
    state: tauri::State<AppStateHandle>,
) -> Result<Vec<TransferCandidateDto>, String> {
    let state = state.lock()?;
    let pairs: Vec<(i64, i64)> = pairs.into_iter().map(|p| (p.out_id, p.in_id)).collect();
    let mut change = PlanAction::new(PlanOp::TransferDismiss);
    for &(out, into) in &pairs {
        change = change.with(PlanRole::Transaction, out).with(PlanRole::Second, into);
    }
    if phone::plan(&state, change)?.is_some() {
        return Ok(pairs.into_iter().map(|(out_id, in_id)| TransferCandidateDto { out_id, in_id }).collect());
    }
    let newly = state.store.dismiss_transfer_candidates(&pairs).map_err(|e| e.to_string())?;
    Ok(newly
        .into_iter()
        .map(|c| TransferCandidateDto {
            out_id: c.out_id,
            in_id: c.in_id,
        })
        .collect())
}

/// Undoes the named dismissals (Undo after `dismiss_transfer_candidates`).
#[tauri::command]
pub fn restore_transfer_candidates(pairs: Vec<TransferCandidateDto>, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    let pairs: Vec<(i64, i64)> = pairs.into_iter().map(|p| (p.out_id, p.in_id)).collect();
    let mut change = PlanAction::new(PlanOp::TransferRestore);
    for &(out, into) in &pairs {
        change = change.with(PlanRole::Transaction, out).with(PlanRole::Second, into);
    }
    if phone::plan(&state, change)?.is_some() {
        return Ok(());
    }
    state.store.restore_transfer_candidates(&pairs).map_err(|e| e.to_string())
}

/// Links two transactions as the two legs of one transfer, so neither
/// counts as income or spending.
#[tauri::command]
pub fn link_transfer(a: i64, b: i64, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    if phone::plan(&state, on(PlanOp::TransferLink, PlanRole::Transaction, a).with(PlanRole::Second, b))?.is_some() {
        return Ok(());
    }
    if state.store.link_transfer(a, b).map_err(|e| e.to_string())? {
        Ok(())
    } else {
        Err("Those two transactions can't be linked as a transfer — they need to be in different accounts, one going out and one coming in, and neither already linked.".to_string())
    }
}

/// Undoes a link, from either leg — both transactions count as ordinary
/// income/spending again.
#[tauri::command]
pub fn unlink_transfer(transaction_id: i64, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    if phone::plan(&state, on(PlanOp::TransferUnlink, PlanRole::Transaction, transaction_id))?.is_some() {
        return Ok(());
    }
    state.store.unlink_transfer(transaction_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn add_tag(transaction_id: i64, tag: String, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    if phone::tag(&state, transaction_id, &tag, true)?.is_some() {
        return Ok(());
    }
    state.store.add_tag(transaction_id, &tag).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn remove_tag(transaction_id: i64, tag: String, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    if phone::tag(&state, transaction_id, &tag, false)?.is_some() {
        return Ok(());
    }
    state.store.remove_tag(transaction_id, &tag).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_all_tags(state: tauri::State<AppStateHandle>) -> Result<Vec<String>, String> {
    let state = state.lock()?;
    state.store.list_all_tags().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_transaction_member(id: i64, member_id: Option<i64>, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    if phone::edit(&state, &[id], || TransactionPatch {
        member: FieldChange::Set(member_id),
        ..Default::default()
    })?
    .is_some()
    {
        return Ok(());
    }
    state.store.set_transaction_member(id, member_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn bulk_set_transaction_member(ids: Vec<i64>, member_id: Option<i64>, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    if phone::edit(&state, &ids, || TransactionPatch {
        member: FieldChange::Set(member_id),
        ..Default::default()
    })?
    .is_some()
    {
        return Ok(());
    }
    state.store.bulk_set_transaction_member(&ids, member_id).map_err(|e| e.to_string())
}

/// Marks or unmarks transactions as "Exclude from budget"; returns how many
/// changed (transfers and generated debt rows are skipped by the store).
#[tauri::command]
pub fn set_transactions_excluded_from_budget(ids: Vec<i64>, excluded: bool, state: tauri::State<AppStateHandle>) -> Result<usize, String> {
    let state = state.lock()?;
    if phone::edit(&state, &ids, || TransactionPatch {
        excluded_from_budget: Some(excluded),
        ..Default::default()
    })?
    .is_some()
    {
        return Ok(ids.len());
    }
    state
        .store
        .set_transactions_excluded_from_budget(&ids, excluded)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_transaction_splits(transaction_id: i64, state: tauri::State<AppStateHandle>) -> Result<Vec<TransactionSplitDto>, String> {
    let state = state.lock()?;
    let splits = state.store.list_transaction_splits(transaction_id).map_err(|e| e.to_string())?;
    Ok(splits
        .into_iter()
        .map(|s| TransactionSplitDto {
            id: s.id,
            category: s.category,
            amount: s.amount.to_string(),
            note: s.note,
        })
        .collect())
}

#[tauri::command]
pub fn set_transaction_splits(
    transaction_id: i64,
    splits: Vec<(String, String, Option<String>)>,
    state: tauri::State<AppStateHandle>,
) -> Result<(), String> {
    let state = state.lock()?;
    let splits = splits
        .into_iter()
        .map(|(category, amount, note)| Ok((category, parse_amount(&amount)?, note)))
        .collect::<Result<Vec<_>, String>>()?;
    if phone::edit(&state, &[transaction_id], || phone::splits(&splits))?.is_some() {
        return Ok(());
    }
    state.store.set_transaction_splits(transaction_id, &splits).map_err(|e| e.to_string())
}

fn category_source_or_user(source: Option<&str>) -> CategorySource {
    source.and_then(CategorySource::parse).unwrap_or(CategorySource::User)
}

#[cfg(test)]
mod category_source_tests {
    use super::*;

    #[test]
    fn an_undo_puts_back_who_set_the_category() {
        assert_eq!(category_source_or_user(Some("rule")).as_str(), "rule");
        assert_eq!(category_source_or_user(Some("classifier")).as_str(), "classifier");
        assert_eq!(category_source_or_user(None).as_str(), "user");
    }
}

#[tauri::command]
pub fn correct_category(
    id: i64,
    category: String,
    // Given by Undo, to put back who had set the category before.
    source: Option<String>,
    confidence: Option<f64>,
    state: tauri::State<AppStateHandle>,
) -> Result<(), String> {
    let mut state = state.lock()?;

    if phone::recategorize(&state, &[id], &category)?.is_some() {
        state.rules = state.store.load_rules().map_err(|e| e.to_string())?;
        return Ok(());
    }
    let description = state
        .store
        .transaction_description(id)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| format!("no transaction with id {id}"))?;

    state
        .store
        .set_category(id, &category, category_source_or_user(source.as_deref()), confidence)
        .map_err(|e| e.to_string())?;

    // teach the rule engine — and persist the rule so it survives a restart
    learner::learn_from_correction(&mut state.rules, &description, &category);
    state.store.upsert_rule(description.trim(), &category).map_err(|e| e.to_string())?;

    Ok(())
}

/// Same as `correct_category`, applied to every id in one call — used by
/// the Transactions tab's multi-select bulk-edit action so N selected rows cost one
/// round trip instead of N. Each transaction still teaches the rule
/// learner from its own description, same as if you'd corrected it one
/// at a time; an id that no longer exists is skipped rather than erroring,
/// same "harmless no-op" convention as the rest of this file.
#[tauri::command]
pub fn bulk_correct_category(ids: Vec<i64>, category: String, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let mut state = state.lock()?;

    if phone::recategorize(&state, &ids, &category)?.is_some() {
        state.rules = state.store.load_rules().map_err(|e| e.to_string())?;
        return Ok(());
    }
    for id in ids {
        let Some(description) = state.store.transaction_description(id).map_err(|e| e.to_string())? else {
            continue;
        };

        state
            .store
            .set_category(id, &category, CategorySource::User, None)
            .map_err(|e| e.to_string())?;

        learner::learn_from_correction(&mut state.rules, &description, &category);
        state.store.upsert_rule(description.trim(), &category).map_err(|e| e.to_string())?;
    }

    Ok(())
}

/// Same as `delete_transaction`, applied to every id in one call — used by
/// the Transactions tab's multi-select bulk-delete action. Echoes `ids` back on
/// success so the frontend's undo toast can call `restore_transactions`
/// with exactly what was deleted, without tracking that set itself.
#[tauri::command]
pub fn bulk_delete_transactions(ids: Vec<i64>, state: tauri::State<AppStateHandle>) -> Result<Vec<i64>, String> {
    let state = state.lock()?;
    if phone::delete(&state, &ids)?.is_some() {
        return Ok(ids);
    }
    let now = chrono::Local::now().naive_local();
    for &id in &ids {
        state.store.delete_transaction(id, now).map_err(|e| e.to_string())?;
    }
    Ok(ids)
}

/// Seeds a recurring item from each selected transaction — merchant,
/// category, amount, and account carried over as-is from the transaction
/// itself, `cadence` applied to every one (the Transactions tab's bulk-actions bar
/// offers a single cadence picker for the whole selection, same as its
/// "Set category to…" applies one category to every selected row). The
/// transaction's own date becomes the recurring item's anchor date —
/// `next_occurrence` walks forward from it to compute the actual next-due
/// date regardless of how far in the past it is. An id that no longer
/// matches any transaction is skipped rather than failing the whole batch.
/// Returns how many were created, for the confirmation message.
#[tauri::command]
pub fn bulk_create_recurring_from_transactions(
    ids: Vec<i64>,
    cadence: String,
    state: tauri::State<AppStateHandle>,
    paths: tauri::State<crate::config::AppPaths>,
    device: tauri::State<crate::device_settings::DeviceSettingsStore>,
) -> Result<usize, String> {
    let state = state.lock()?;
    let transactions = state.store.all_transactions().map_err(|e| e.to_string())?;

    let mut created = 0;
    for id in ids {
        let Some(t) = transactions.iter().find(|t| t.id == id) else {
            continue;
        };
        let change = PlanAction::new(PlanOp::BillCreate)
            .with(PlanRole::Account, t.account_id)
            .set("merchant", &t.transaction.description)
            .maybe("category", t.transaction.category.as_deref())
            .set("amount", t.transaction.amount)
            .set("cadence", &cadence)
            .set("anchor", t.transaction.date);
        if phone::plan(&state, change)?.is_none() {
            state
                .store
                .create_recurring(
                    &t.transaction.description,
                    t.transaction.category.as_deref(),
                    t.transaction.amount,
                    &cadence,
                    t.transaction.date,
                    Some(t.account_id),
                )
                .map_err(|e| e.to_string())?;
        }
        refresh_open_reminders(&state.store, &paths, &device);
        created += 1;
    }
    Ok(created)
}

#[tauri::command]
pub fn update_transaction_amount(id: i64, amount: String, state: tauri::State<AppStateHandle>) -> Result<bool, String> {
    let state = state.lock()?;
    let amount = parse_amount(&amount)?;
    if phone::edit(&state, &[id], || TransactionPatch {
        amount: Some(amount.to_string()),
        ..Default::default()
    })?
    .is_some()
    {
        return Ok(false);
    }
    state.store.update_transaction_amount(id, amount).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_transaction_principal_amount(id: i64, principal_amount: Option<String>, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    let principal_amount = principal_amount.map(|a| parse_amount(&a)).transpose()?;
    if phone::edit(&state, &[id], || TransactionPatch {
        principal: FieldChange::Set(principal_amount.map(|a| a.to_string())),
        ..Default::default()
    })?
    .is_some()
    {
        return Ok(());
    }
    state
        .store
        .update_transaction_principal_amount(id, principal_amount)
        .map_err(|e| e.to_string())
}

/// Sets, changes or clears (`null`) a transaction's own freeform note. See
/// `Store::update_transaction_notes` for the validation/whitespace rules
/// and why a missing/deleted transaction is a real error here, not a
/// silent no-op like most `update_transaction_*` commands.
#[tauri::command]
pub fn update_transaction_notes(transaction_id: i64, notes: Option<String>, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    if phone::edit(&state, &[transaction_id], || TransactionPatch {
        notes: FieldChange::Set(notes.clone()),
        ..Default::default()
    })?
    .is_some()
    {
        return Ok(());
    }
    state
        .store
        .update_transaction_notes(transaction_id, notes.as_deref())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_transaction_account(id: i64, account_id: i64, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    if state.store.transaction_is_settled(id).map_err(|e| e.to_string())? {
        return Err("This transaction was already counted when you reconciled its account, so it can't be moved to another account.".into());
    }
    if phone::edit(&state, &[id], || TransactionPatch {
        account: Some(account_id),
        ..Default::default()
    })?
    .is_some()
    {
        return Ok(());
    }
    state.store.update_transaction_account(id, account_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_transaction_date(id: i64, date: String, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    let date = parse_date(&date)?;
    if phone::edit(&state, &[id], || TransactionPatch {
        date: Some(date.to_string()),
        ..Default::default()
    })?
    .is_some()
    {
        return Ok(());
    }
    state.store.update_transaction_date(id, date).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_transaction_description(id: i64, description: String, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    if description.trim().is_empty() {
        return Err("Description can't be empty.".to_string());
    }
    if phone::edit(&state, &[id], || TransactionPatch {
        description: Some(description.trim().to_string()),
        ..Default::default()
    })?
    .is_some()
    {
        return Ok(());
    }
    state
        .store
        .update_transaction_description(id, description.trim())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_transaction(id: i64, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    if phone::delete(&state, &[id])?.is_some() {
        return Ok(());
    }
    let now = chrono::Local::now().naive_local();
    state.store.delete_transaction(id, now).map_err(|e| e.to_string())
}

/// Undoes `delete_transaction`/`bulk_delete_transactions` — the Transactions
/// tab's bulk-delete "Undo" toast calls this with exactly the ids it was told
/// were deleted.
#[tauri::command]
pub fn restore_transactions(ids: Vec<i64>, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    if phone::restore(&state, &ids)?.is_some() {
        return Ok(());
    }
    state.store.restore_transactions(&ids).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn apply_debt_payment(
    source_transaction_id: i64,
    debt_account_id: i64,
    amount: String,
    date: String,
    state: tauri::State<AppStateHandle>,
) -> Result<(), String> {
    let state = state.lock()?;
    let amount = parse_amount(&amount)?;
    let date = parse_date(&date)?;
    if phone::plan(
        &state,
        on(PlanOp::DebtApply, PlanRole::Transaction, source_transaction_id)
            .with(PlanRole::DebtAccount, debt_account_id)
            .set("amount", amount)
            .set("date", date),
    )?
    .is_some()
    {
        return Ok(());
    }
    state
        .store
        .apply_debt_payment(source_transaction_id, debt_account_id, amount, date)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn unapply_debt_payment(source_transaction_id: i64, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    if phone::plan(&state, on(PlanOp::DebtUnapply, PlanRole::Transaction, source_transaction_id))?.is_some() {
        return Ok(());
    }
    state.store.unapply_debt_payment(source_transaction_id).map_err(|e| e.to_string())
}

#[derive(Serialize)]
pub struct AnomalyFlagDto {
    pub transaction_id: i64,
    pub kind: String,
    pub detail: String,
}

/// The user looked at a flag and it's fine — see `Store::dismiss_anomaly`.
#[tauri::command]
pub fn dismiss_anomaly_flag(transaction_id: i64, kind: String, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    let state = state.lock()?;
    let change = on(PlanOp::AnomalyDismiss, PlanRole::Transaction, transaction_id).set("kind", &kind);
    if phone::plan(&state, change)?.is_some() {
        return Ok(());
    }
    state.store.dismiss_anomaly(transaction_id, &kind).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_anomaly_flags(state: tauri::State<AppStateHandle>) -> Result<Vec<AnomalyFlagDto>, String> {
    let state = state.lock()?;
    let flags = state.store.open_anomaly_flags().map_err(|e| e.to_string())?;
    Ok(flags
        .into_iter()
        .map(|f| AnomalyFlagDto {
            transaction_id: f.transaction_id,
            kind: f.kind,
            detail: f.detail,
        })
        .collect())
}

#[tauri::command]
pub fn get_stats(state: tauri::State<AppStateHandle>) -> Result<Stats, String> {
    let state = state.lock()?;
    // Counted in SQL rather than by loading every transaction (see `Store::category_counts` for what
    // each count means: "needs a category" is exactly "no category name").
    let counts = state.store.category_counts().map_err(|e| e.to_string())?;
    Ok(Stats {
        total: counts.total,
        auto_categorized: counts.auto_categorized,
        user_confirmed: counts.user_confirmed,
        uncategorized: counts.uncategorized,
    })
}

#[cfg(test)]
mod account_move_tests {
    use super::*;
    use crate::runtime::AppRuntime;
    use budget_core::rules::RuleSet;

    fn state_with(rows: &[(&str, &str)]) -> (AppState, Vec<i64>, i64, i64) {
        let store = Store::open_in_memory().unwrap();
        let from = store.get_or_create_account("Checking", AccountType::Checking).unwrap();
        let to = store.get_or_create_account("Savings", AccountType::Savings).unwrap();
        let ids = rows
            .iter()
            .map(|(date, description)| {
                let tx = budget_core::models::Transaction {
                    date: date.parse().unwrap(),
                    description: description.to_string(),
                    amount: "-5.00".parse().unwrap(),
                    category: None,
                };
                store.save_transactions_with_ids(from, &[tx]).unwrap()[0]
            })
            .collect();
        (
            AppState {
                store,
                rules: RuleSet::new(vec![]),
                import_review: None,
            },
            ids,
            from,
            to,
        )
    }

    fn today() -> chrono::NaiveDate {
        "2026-10-29".parse().unwrap()
    }

    #[test]
    fn preview_then_commit_moves_the_rows_and_reports_exact_counts() {
        let runtime = AppRuntime::no_profile_open();
        let (state, ids, _, to) = state_with(&[("2026-10-05", "Cafe"), ("2026-10-06", "Bus")]);
        runtime.install(state);
        let preview = preview_account_move(&runtime, &ids, to, today(), &[]).unwrap();
        let json = serde_json::to_value(&preview).unwrap();
        assert_eq!(json["contractVersion"], 2);
        assert_eq!(json["preview"]["effectiveCount"], 2);
        assert_eq!(json["preview"]["canCommit"], true);
        assert_eq!(json["preview"]["total"], "-10.00");
        let token = preview.preview.token.clone();
        let done = serde_json::to_value(commit_account_move(&runtime, &ids, to, &token, today(), "op-test-a", &[]).unwrap()).unwrap();
        assert_eq!(
            (done["status"].as_str(), done["movedCount"].as_u64(), done["alreadyThereCount"].as_u64()),
            (Some("moved"), Some(2), Some(0))
        );
        // The same request again (a lost reply, retried) is answered from the record, not applied twice.
        let replay = serde_json::to_value(commit_account_move(&runtime, &ids, to, &token, today(), "op-test-a", &[]).unwrap()).unwrap();
        assert_eq!(
            (replay["status"].as_str(), replay["replayed"].as_bool(), replay["movedCount"].as_u64()),
            (Some("moved"), Some(true), Some(2))
        );
        // A new request with the used-up token never moves again.
        let again = serde_json::to_value(commit_account_move(&runtime, &ids, to, &token, today(), "op-test-e", &[]).unwrap()).unwrap();
        assert_ne!(again["status"], "moved", "a reused token never moves again");
        assert_eq!(again["movedCount"], 0);
        // The same operation id with a different request is a conflict.
        let conflict = serde_json::to_value(commit_account_move(&runtime, &ids[..1], to, &token, today(), "op-test-a", &[]).unwrap()).unwrap();
        assert_eq!(conflict["status"], "operation_conflict");
    }

    #[test]
    fn requests_from_a_replaced_or_locked_profile_session_are_refused_before_any_row_is_read() {
        let runtime = AppRuntime::no_profile_open();
        let (first, ids_first, _, to_first) = state_with(&[("2026-10-05", "Cafe")]);
        runtime.install(first);
        let old_revision = runtime.current_revision();
        let token = preview_account_move(&runtime, &ids_first, to_first, today(), &[]).unwrap().preview.token;
        // A different profile takes over; its numeric ids are the same as the first profile's.
        let (second, ids_second, from_second, to_second) = state_with(&[("2026-10-05", "Cafe")]);
        runtime.install(second);
        assert_eq!(ids_first, ids_second, "the same numbers name different rows in each profile");
        let stale = crate::request_session::enter(Some(old_revision));
        let preview_error = preview_account_move(&runtime, &ids_first, to_first, today(), &[]).err().unwrap();
        assert!(preview_error.starts_with("STALE_PROFILE:"), "{preview_error}");
        let commit_error = commit_account_move(&runtime, &ids_first, to_first, &token, today(), "op-test-b", &[])
            .err()
            .unwrap();
        assert!(commit_error.starts_with("STALE_PROFILE:"), "{commit_error}");
        drop(stale);
        // The new profile's row did not move.
        let owner: i64 = {
            let guard = runtime.lock().unwrap();
            guard
                .store
                .all_transactions()
                .unwrap()
                .iter()
                .find(|t| t.id == ids_second[0])
                .unwrap()
                .account_id
        };
        assert_eq!(owner, from_second);
        assert_ne!(owner, to_second);
        runtime.lock_profile("synthetic");
        let locked = preview_account_move(&runtime, &ids_second, to_second, today(), &[]).err().unwrap();
        assert!(locked.starts_with("PROFILE_LOCKED:"), "{locked}");
        let locked = commit_account_move(&runtime, &ids_second, to_second, "token", today(), "op-test-c", &[])
            .err()
            .unwrap();
        assert!(locked.starts_with("PROFILE_LOCKED:"), "{locked}");
    }

    #[test]
    fn a_blocked_or_all_there_request_is_reported_without_changing_anything() {
        let runtime = AppRuntime::no_profile_open();
        let (state, ids, from, to) = state_with(&[("2026-10-05", "Cafe")]);
        runtime.install(state);
        let preview = preview_account_move(&runtime, &ids, from, today(), &[]).unwrap();
        assert!(!preview.preview.can_commit);
        let done =
            serde_json::to_value(commit_account_move(&runtime, &ids, from, &preview.preview.token, today(), "op-test-d", &[]).unwrap()).unwrap();
        assert_eq!(done["status"], "nothing_to_move");
        assert_eq!(done["alreadyThereCount"], 1);
        {
            let guard = runtime.lock().unwrap();
            guard.store.set_account_hidden(to, true).unwrap();
        }
        assert!(preview_account_move(&runtime, &ids, to, today(), &[]).err().unwrap().contains("hidden"));
    }
}
