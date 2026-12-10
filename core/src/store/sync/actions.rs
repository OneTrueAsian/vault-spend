use super::validation::{date, money};
use super::*;
use crate::models::Transaction;
use rusqlite::OptionalExtension;
use rust_decimal::Decimal;

pub(super) fn map_action<R: Clone, S>(
    action: &TransactionAction<R>,
    mut map: impl FnMut(SyncEntity, &R) -> Result<S, SyncError>,
) -> Result<TransactionAction<S>, SyncError> {
    let member =
        |change: &FieldChange<Option<R>>, map: &mut dyn FnMut(SyncEntity, &R) -> Result<S, SyncError>| -> Result<FieldChange<Option<S>>, SyncError> {
            Ok(match change {
                FieldChange::Keep => FieldChange::Keep,
                FieldChange::Set(v) => FieldChange::Set(v.as_ref().map(|r| map(SyncEntity::Member, r)).transpose()?),
            })
        };
    Ok(match action {
        TransactionAction::Create { account, draft } => TransactionAction::Create {
            account: map(SyncEntity::Account, account)?,
            draft: TransactionDraft {
                date: draft.date.clone(),
                description: draft.description.clone(),
                amount: draft.amount.clone(),
                category: draft.category.clone(),
                member: draft.member.as_ref().map(|r| map(SyncEntity::Member, r)).transpose()?,
                notes: draft.notes.clone(),
                splits: draft.splits.clone(),
                tags: draft.tags.clone(),
            },
        },
        TransactionAction::Edit { transaction, patch } => TransactionAction::Edit {
            transaction: map(SyncEntity::Transaction, transaction)?,
            patch: TransactionPatch {
                account: patch.account.as_ref().map(|r| map(SyncEntity::Account, r)).transpose()?,
                date: patch.date.clone(),
                description: patch.description.clone(),
                amount: patch.amount.clone(),
                principal: patch.principal.clone(),
                category: patch.category.clone(),
                member: member(&patch.member, &mut map)?,
                notes: patch.notes.clone(),
                splits: patch.splits.clone(),
                tags: patch.tags.clone(),
                excluded_from_budget: patch.excluded_from_budget,
                cleared: patch.cleared,
            },
        },
        TransactionAction::Delete { transaction } => TransactionAction::Delete {
            transaction: map(SyncEntity::Transaction, transaction)?,
        },
        TransactionAction::Restore { transaction } => TransactionAction::Restore {
            transaction: map(SyncEntity::Transaction, transaction)?,
        },
        TransactionAction::Plan { plan } => TransactionAction::Plan {
            plan: super::PlanAction {
                op: plan.op,
                refs: plan
                    .refs
                    .iter()
                    .map(|(role, reference)| Ok((*role, map(role.entity(), reference)?)))
                    .collect::<Result<_, SyncError>>()?,
                values: plan.values.clone(),
            },
        },
    })
}
pub(super) fn map_snapshot<R: Clone, S>(
    b: &TransactionSnapshot<R>,
    mut map: impl FnMut(SyncEntity, &R) -> Result<S, SyncError>,
) -> Result<TransactionSnapshot<S>, SyncError> {
    Ok(TransactionSnapshot {
        account: map(SyncEntity::Account, &b.account)?,
        date: b.date.clone(),
        description: b.description.clone(),
        amount: b.amount.clone(),
        principal: b.principal.clone(),
        category: b.category.clone(),
        member: b.member.as_ref().map(|r| map(SyncEntity::Member, r)).transpose()?,
        notes: b.notes.clone(),
        splits: b.splits.clone(),
        tags: b.tags.clone(),
        excluded_from_budget: b.excluded_from_budget,
        cleared: b.cleared,
        deleted: b.deleted,
        settled: b.settled,
        linked: b.linked,
    })
}
pub(super) fn dependencies(
    action: &TransactionAction<SyncReference>,
    before: &Option<TransactionSnapshot<SyncReference>>,
) -> Result<Vec<String>, SyncError> {
    let mut values = std::collections::BTreeSet::new();
    let mut visit = |_: SyncEntity, r: &SyncReference| {
        if let Some(producer) = &r.created_by {
            schema::identifier(producer)?;
            values.insert(producer.clone());
        }
        Ok(r.clone())
    };
    map_action(action, &mut visit)?;
    if let Some(b) = before {
        map_snapshot(b, &mut visit)?;
    }
    Ok(values.into_iter().collect())
}
fn move_error(error: super::super::MoveError) -> SyncError {
    match error {
        super::super::MoveError::Db(e) => SyncError::Storage(e),
        _ => SyncError::Held(SyncHold::MoveNeedsReview),
    }
}
fn notes_error(error: super::super::NotesError) -> SyncError {
    match error {
        super::super::NotesError::Db(e) => SyncError::Storage(e),
        super::super::NotesError::Invalid(_) => SyncError::InvalidInput("invalid notes"),
    }
}
fn splits_total(splits: &[SyncSplit], amount: Decimal) -> Result<(), SyncError> {
    if splits.is_empty() {
        return Ok(());
    }
    let mut sum = Decimal::ZERO;
    for s in splits {
        sum = sum.checked_add(money(&s.amount)?).ok_or(SyncError::InvalidInput("split overflow"))?;
    }
    if sum != amount {
        return Err(SyncError::InvalidInput("splits do not sum to transaction amount"));
    }
    Ok(())
}
impl Store {
    pub(super) fn sync_transaction_snapshot(&self, id: i64) -> Result<TransactionSnapshot<i64>, SyncError> {
        let raw=self.conn.query_row("SELECT account_id,date,description,amount,principal_amount,category,member_id,notes,excluded_from_budget,cleared,deleted_at IS NOT NULL,reconciliation_id IS NOT NULL FROM transactions WHERE id=?1",[id],|r|{
            Ok(TransactionSnapshot{account:r.get(0)?,date:r.get(1)?,description:r.get(2)?,amount:r.get(3)?,principal:r.get(4)?,category:r.get(5)?,member:r.get(6)?,notes:r.get(7)?,splits:vec![],tags:vec![],excluded_from_budget:r.get(8)?,cleared:r.get(9)?,deleted:r.get(10)?,settled:r.get(11)?,linked:false})
        }).optional()?.ok_or(SyncError::Held(SyncHold::MissingReference{entity:SyncEntity::Transaction,id:SyncRowId::new(id)?}))?;
        let mut value = raw;
        value.amount = money(&value.amount)?.normalize().to_string();
        value.principal = value.principal.map(|raw| money(&raw).map(|n| n.normalize().to_string())).transpose()?;
        value.splits = self
            .list_transaction_splits(id)?
            .into_iter()
            .map(|s| SyncSplit {
                category: s.category,
                amount: s.amount.normalize().to_string(),
                note: s.note,
            })
            .collect();
        let mut q = self
            .conn
            .prepare("SELECT tag FROM transaction_tags WHERE transaction_id=?1 ORDER BY tag COLLATE NOCASE,tag")?;
        value.tags = q.query_map([id], |r| r.get(0))?.collect::<rusqlite::Result<_>>()?;
        value.linked=self.conn.query_row("SELECT EXISTS(SELECT 1 FROM transfer_links WHERE out_transaction_id=?1 OR in_transaction_id=?1) OR EXISTS(SELECT 1 FROM debt_payments WHERE source_transaction_id=?1 OR generated_transaction_id=?1)",[id],|r|r.get(0))?;
        Ok(value)
    }
    pub(super) fn check_transaction_before(
        &self,
        key: &str,
        action: &LocalTransactionAction,
        expected: &TransactionSnapshot<SyncReference>,
        actual: &TransactionSnapshot<i64>,
    ) -> Result<(), SyncError> {
        let mut fields = std::collections::BTreeSet::new();
        macro_rules! check {
            ($field:ident) => {
                if expected.$field != actual.$field {
                    fields.insert(stringify!($field).to_string());
                }
            };
        }
        let patch = if let TransactionAction::Edit { patch, .. } = action {
            Some(patch)
        } else {
            None
        };
        let all = patch.is_none();
        if actual.deleted != expected.deleted {
            fields.insert("deleted".into());
        }
        if (all || patch.is_some_and(|p| p.account.is_some()))
            && self.resolve_sync_reference(key, SyncEntity::Account, &expected.account)? != actual.account
        {
            fields.insert("account".into());
        }
        if all || patch.is_some_and(|p| p.member.changed()) {
            let member = expected
                .member
                .as_ref()
                .map(|r| self.resolve_sync_reference(key, SyncEntity::Member, r))
                .transpose()?;
            if member != actual.member {
                fields.insert("member".into());
            }
        }
        if all || patch.is_some_and(|p| p.date.is_some() || p.account.is_some()) {
            check!(date);
        }
        if all || patch.is_some_and(|p| p.description.is_some()) {
            check!(description);
        }
        if all || patch.is_some_and(|p| p.amount.is_some() || p.principal.changed() || p.account.is_some() || p.splits.is_some()) {
            check!(amount);
        }
        if all || patch.is_some_and(|p| p.principal.changed() || p.account.is_some()) {
            check!(principal);
        }
        if all || patch.is_some_and(|p| p.category.changed()) {
            check!(category);
        }
        if all || patch.is_some_and(|p| p.notes.changed()) {
            check!(notes);
        }
        if all || patch.is_some_and(|p| p.splits.is_some()) {
            check!(splits);
        } else if patch.is_some_and(|p| p.amount.is_some()) {
            let amounts = |v: &[SyncSplit]| v.iter().map(|s| s.amount.clone()).collect::<Vec<_>>();
            if amounts(&expected.splits) != amounts(&actual.splits) {
                fields.insert("split_amounts".into());
            }
        }
        if all || patch.is_some_and(|p| p.tags.is_some()) {
            check!(tags);
        }
        if all || patch.is_some_and(|p| p.excluded_from_budget.is_some()) {
            check!(excluded_from_budget);
        }
        if all || patch.is_some_and(|p| p.cleared.is_some() || p.account.is_some()) {
            check!(cleared);
        }
        if all || patch.is_some_and(|p| p.account.is_some()) {
            check!(settled);
            check!(linked);
        }
        if fields.is_empty() {
            Ok(())
        } else {
            Err(SyncError::Held(SyncHold::FieldsChanged {
                fields: fields.into_iter().collect(),
            }))
        }
    }
    fn require_local_reference(&self, entity: SyncEntity, id: i64) -> Result<(), SyncError> {
        SyncRowId::new(id)?;
        let exists: bool = self
            .conn
            .query_row(&format!("SELECT EXISTS(SELECT 1 FROM {} WHERE id=?1)", entity.table()), [id], |r| {
                r.get(0)
            })?;
        if !exists {
            return Err(SyncError::Held(SyncHold::MissingReference {
                entity,
                id: SyncRowId::new(id)?,
            }));
        }
        Ok(())
    }
    fn apply_sync_splits(&self, id: i64, splits: &[SyncSplit]) -> Result<Vec<SyncOutput>, SyncError> {
        let lines = splits
            .iter()
            .map(|s| {
                Ok((
                    s.category.clone().ok_or(SyncError::InvalidInput("split category required"))?,
                    money(&s.amount)?,
                    s.note.clone(),
                ))
            })
            .collect::<Result<Vec<_>, SyncError>>()?;
        for s in splits {
            if let Some(category) = &s.category {
                self.create_category(category, None)?;
            }
        }
        self.set_transaction_splits(id, &lines)?;
        self.list_transaction_splits(id)?
            .into_iter()
            .enumerate()
            .map(|(slot, s)| {
                Ok(SyncOutput {
                    entity: SyncEntity::TransactionSplit,
                    id: SyncRowId::new(s.id)?,
                    slot: slot as u32,
                })
            })
            .collect()
    }
    fn apply_sync_tags(&self, id: i64, tags: &[String]) -> Result<(), SyncError> {
        self.set_transaction_tags(id, tags)?;
        Ok(())
    }
    pub(super) fn execute_sync_action(&self, action: &LocalTransactionAction, now: chrono::NaiveDateTime) -> Result<Vec<SyncOutput>, SyncError> {
        match action {
            TransactionAction::Plan { plan } => self.execute_plan(plan, now),
            TransactionAction::Create { account, draft } => {
                self.require_local_reference(SyncEntity::Account, *account)?;
                if let Some(member) = draft.member {
                    self.require_local_reference(SyncEntity::Member, member)?;
                }
                let amount = money(&draft.amount)?;
                splits_total(&draft.splits, amount)?;
                let tx = Transaction {
                    date: date(&draft.date)?,
                    description: draft.description.clone(),
                    amount,
                    category: draft.category.clone(),
                };
                let id = self.create_transaction(*account, &tx, draft.notes.as_deref()).map_err(notes_error)?;
                self.set_transaction_member(id, draft.member)?;
                let mut outputs = vec![SyncOutput {
                    entity: SyncEntity::Transaction,
                    id: SyncRowId::new(id)?,
                    slot: 0,
                }];
                if !draft.splits.is_empty() {
                    outputs.extend(self.apply_sync_splits(id, &draft.splits)?);
                }
                self.apply_sync_tags(id, &draft.tags)?;
                // The computer guesses and links once everything from the phone has arrived.
                if draft.category.is_none() && draft.splits.is_empty() {
                    self.note_followup("guess", id)?;
                }
                self.note_followup("link", 0)?;
                Ok(outputs)
            }
            TransactionAction::Edit { transaction, patch } => {
                let before = self.sync_transaction_snapshot(*transaction)?;
                if before.deleted {
                    return Err(SyncError::Held(SyncHold::FieldsChanged {
                        fields: vec!["deleted".into()],
                    }));
                }
                if before.linked {
                    return Err(SyncError::Held(SyncHold::LinkedTransaction));
                }
                let financial =
                    patch.amount.is_some() || patch.date.is_some() || patch.principal.changed() || patch.account.is_some() || patch.cleared.is_some();
                if before.settled && financial {
                    return Err(SyncError::Held(SyncHold::MoveNeedsReview));
                }
                let account = patch.account.unwrap_or(before.account);
                self.require_local_reference(SyncEntity::Account, account)?;
                if let FieldChange::Set(Some(member)) = patch.member {
                    self.require_local_reference(SyncEntity::Member, member)?;
                }
                let amount = money(patch.amount.as_deref().unwrap_or(&before.amount))?;
                let principal = match &patch.principal {
                    FieldChange::Keep => before.principal.as_ref(),
                    FieldChange::Set(v) => v.as_ref(),
                };
                if let Some(raw) = principal {
                    super::super::reconcile::validate_principal(self.account_kind(account)?, amount, money(raw)?)
                        .map_err(|_| SyncError::InvalidInput("invalid principal part"))?;
                }
                if let Some(splits) = &patch.splits {
                    splits_total(splits, amount)?;
                }
                if let Some(amount) = &patch.amount {
                    self.update_transaction_amount(*transaction, money(amount)?)?;
                }
                if let Some(date_value) = &patch.date {
                    self.update_transaction_date(*transaction, date(date_value)?)?;
                }
                if let FieldChange::Set(principal) = &patch.principal {
                    self.update_transaction_principal_amount(*transaction, principal.as_ref().map(|v| money(v)).transpose()?)?;
                }
                if let Some(description) = &patch.description {
                    self.update_transaction_description(*transaction, description)?;
                }
                if let FieldChange::Set(category) = &patch.category {
                    match category {
                        Some(name) => self.set_category(*transaction, name, super::super::CategorySource::User, None)?,
                        None => self.clear_transaction_category(*transaction)?,
                    }
                }
                if let FieldChange::Set(member) = patch.member {
                    self.set_transaction_member(*transaction, member)?;
                }
                if let FieldChange::Set(notes) = &patch.notes {
                    self.update_transaction_notes(*transaction, notes.as_deref()).map_err(notes_error)?;
                }
                let outputs = if let Some(splits) = &patch.splits {
                    self.apply_sync_splits(*transaction, splits)?
                } else {
                    vec![]
                };
                if let Some(tags) = &patch.tags {
                    self.apply_sync_tags(*transaction, tags)?;
                }
                if let Some(excluded) = patch.excluded_from_budget {
                    self.set_transactions_excluded_from_budget(&[*transaction], excluded)?;
                }
                if let Some(cleared) = patch.cleared {
                    self.set_transactions_cleared(&[*transaction], cleared)?;
                }
                if patch.account.is_some() {
                    let preview = self.preview_account_move(&[*transaction], account, now.date()).map_err(move_error)?;
                    if !preview.can_commit {
                        return Err(SyncError::Held(SyncHold::MoveNeedsReview));
                    }
                    match self
                        .move_transactions_to_account(&[*transaction], account, &preview.token, now.date())
                        .map_err(move_error)?
                    {
                        super::super::MoveOutcome::Moved(_) | super::super::MoveOutcome::NothingToMove(_) => {}
                        _ => return Err(SyncError::Held(SyncHold::MoveNeedsReview)),
                    }
                }
                Ok(outputs)
            }
            TransactionAction::Delete { transaction } | TransactionAction::Restore { transaction } => {
                let before = self.sync_transaction_snapshot(*transaction)?;
                if before.linked {
                    return Err(SyncError::Held(SyncHold::LinkedTransaction));
                }
                if before.settled {
                    return Err(SyncError::Held(SyncHold::MoveNeedsReview));
                }
                let restore = matches!(action, TransactionAction::Restore { .. });
                if before.deleted != restore {
                    return Err(SyncError::Held(SyncHold::FieldsChanged {
                        fields: vec!["deleted".into()],
                    }));
                }
                if restore {
                    self.restore_transactions(&[*transaction])?;
                } else {
                    self.delete_transaction(*transaction, now)?;
                }
                Ok(vec![])
            }
        }
    }
}
