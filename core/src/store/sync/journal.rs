use super::resolve::Allow;
use super::*;
use super::{
    actions::{dependencies, map_action, map_snapshot},
    schema::{digest, identifier},
    validation::{normalize_action, output_shape, target},
};
use rusqlite::{OptionalExtension, params};
const MAX_JOURNAL_BYTES: i64 = 64 * 1024 * 1024;

impl Store {
    /// Applies a transaction locally and records its immutable intent in the same database commit.
    /// This intentionally refuses current view-only phone copies. No application command exposes it yet.
    pub fn record_sync_transaction(
        &self,
        scope: &SyncScope,
        operation_id: &str,
        mut action: LocalTransactionAction,
        now: chrono::NaiveDateTime,
    ) -> Result<RecordedSyncChange, SyncError> {
        identifier(operation_id)?;
        normalize_action(&mut action)?;
        validation::date(&now.date().to_string())?;
        let request_digest = digest(&action)?;
        self.sync_unit(|| {
            let key = self.require_sync_scope(scope)?;
            let earlier: Option<(String, String)> = self
                .conn
                .query_row(
                    "SELECT request_digest,entry_json FROM sync_journal WHERE scope_key=?1 AND operation_id=?2",
                    params![key, operation_id],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?;
            if let Some((saved, raw)) = earlier {
                if saved != request_digest {
                    return Err(SyncError::OperationReuse);
                }
                let entry = SyncEntry::from_json(&raw)?;
                return Ok(RecordedSyncChange {
                    outputs: entry.outputs.clone(),
                    entry,
                });
            }
            let (count, bytes): (i64, i64) = self.conn.query_row(
                "SELECT COUNT(*),COALESCE(SUM(LENGTH(entry_json)),0) FROM sync_journal WHERE scope_key=?1",
                [&key],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )?;
            if count >= MAX_PENDING_SYNC_ENTRIES as i64 || bytes >= MAX_JOURNAL_BYTES {
                return Err(SyncError::LimitExceeded);
            }
            let sequence: i64 = self
                .conn
                .query_row("SELECT next_sequence FROM sync_copies WHERE scope_key=?1", [&key], |r| r.get(0))?;
            if sequence <= 0 || sequence == i64::MAX {
                return Err(SyncError::LimitExceeded);
            }
            let wire_action = map_action(&action, |entity, id| self.local_sync_reference(&key, entity, *id))?;
            let before = target(&action).map(|id| self.sync_transaction_snapshot(*id)).transpose()?;
            let wire_before = before
                .as_ref()
                .map(|value| map_snapshot(value, |entity, id| self.local_sync_reference(&key, entity, *id)))
                .transpose()?;
            let state = match &action {
                TransactionAction::Plan { plan } => self.plan_state(plan)?,
                _ => None,
            };
            let outputs = self.execute_sync_action(&action, now)?;
            let entry = SyncEntry {
                scope: scope.clone(),
                operation_id: operation_id.into(),
                sequence: sequence as u64,
                recorded_at: now.format("%Y-%m-%dT%H:%M:%S%.f").to_string(),
                action: wire_action,
                before: wire_before,
                state,
                outputs: outputs.clone(),
                dependencies: vec![],
            };
            let mut entry = entry;
            entry.dependencies = dependencies(&entry.action, &entry.before)?;
            self.validate_sync_entry(&entry)?;
            let json = entry.to_json()?;
            if bytes + json.len() as i64 > MAX_JOURNAL_BYTES {
                return Err(SyncError::LimitExceeded);
            }
            self.conn.execute(
                "INSERT INTO sync_journal(scope_key,operation_id,sequence,request_digest,entry_json) VALUES(?1,?2,?3,?4,?5)",
                params![key, operation_id, sequence, request_digest, json],
            )?;
            for output in &outputs {
                self.conn.execute(
                    "INSERT INTO sync_local_outputs(scope_key,entity,row_id,operation_id,slot) VALUES(?1,?2,?3,?4,?5)",
                    params![key, output.entity.name(), output.id.get(), operation_id, output.slot],
                )?;
            }
            self.conn
                .execute("UPDATE sync_copies SET next_sequence=next_sequence+1 WHERE scope_key=?1", [&key])?;
            Ok(RecordedSyncChange { entry, outputs })
        })
    }
    pub fn pending_sync_entries(&self, scope: &SyncScope, limit: usize) -> Result<Vec<SyncEntry>, SyncError> {
        if limit == 0 || limit > MAX_SYNC_BATCH {
            return Err(SyncError::LimitExceeded);
        }
        let key = self.require_sync_scope(scope)?;
        let mut q = self
            .conn
            .prepare("SELECT entry_json FROM sync_journal WHERE scope_key=?1 AND acknowledged=0 ORDER BY sequence LIMIT ?2")?;
        let entries = q
            .query_map(params![key, limit as i64], |r| r.get::<_, String>(0))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        entries.into_iter().map(|raw| SyncEntry::from_json(&raw)).collect()
    }
    pub(super) fn validate_sync_entry(&self, entry: &SyncEntry) -> Result<(), SyncError> {
        identifier(&entry.operation_id)?;
        entry.to_json()?;
        if entry.sequence == 0 || entry.sequence > i64::MAX as u64 {
            return Err(SyncError::InvalidInput("invalid sequence"));
        }
        let at = entry
            .recorded_at
            .parse::<chrono::NaiveDateTime>()
            .map_err(|_| SyncError::InvalidInput("invalid record time"))?;
        validation::date(&at.date().to_string())?;
        let mut canonical = entry.action.clone();
        normalize_action(&mut canonical)?;
        if canonical != entry.action {
            return Err(SyncError::InvalidInput("noncanonical action"));
        }
        if target(&entry.action).is_some() != entry.before.is_some() {
            return Err(SyncError::InvalidInput("missing or unexpected before-values"));
        }
        if let Some(before) = &entry.before {
            validation::date(&before.date)?;
            validation::money(&before.amount)?;
            if before.splits.len() > model::MAX_SPLITS || before.tags.len() > model::MAX_TAGS {
                return Err(SyncError::LimitExceeded);
            }
        }
        if dependencies(&entry.action, &entry.before)? != entry.dependencies
            || entry.dependencies.len() > 128
            || entry.dependencies.iter().any(|s| s == &entry.operation_id)
        {
            return Err(SyncError::InvalidInput("invalid dependencies"));
        }
        let actual = entry.outputs.iter().map(|o| (o.entity, o.slot)).collect::<Vec<_>>();
        if output_shape(&entry.action) != actual {
            return Err(SyncError::InvalidInput("invalid output slots"));
        }
        let unique = entry.outputs.iter().map(|o| (o.entity, o.id)).collect::<std::collections::BTreeSet<_>>();
        if unique.len() != entry.outputs.len() {
            return Err(SyncError::InvalidInput("duplicate output identity"));
        }
        Ok(())
    }
    /// Offline apply only. The caller supplies trusted profile/incarnation authority.
    pub fn replay_sync_transaction(&self, authority: &SyncAuthority, entry: &SyncEntry) -> Result<SyncApplyOutcome, SyncError> {
        self.replay_sync_entry(authority, entry, &Allow::default(), &[], true)
    }
    fn check_sync_authority(&self, authority: &SyncAuthority, entry: &SyncEntry) -> Result<(), SyncError> {
        if authority.profile_id != entry.scope.identity.profile_id {
            return Err(SyncError::WrongProfile);
        }
        if authority.incarnation != entry.scope.identity.incarnation {
            return Err(SyncError::WrongIncarnation);
        }
        self.validate_sync_entry(entry)
    }
    /// `held_earlier` are the sequences before this one still waiting on the person, none of which
    /// touch what this entry touches. With `commit` false the entry is only tried.
    pub(super) fn replay_sync_entry(
        &self,
        authority: &SyncAuthority,
        entry: &SyncEntry,
        allow: &Allow,
        held_earlier: &[u64],
        commit: bool,
    ) -> Result<SyncApplyOutcome, SyncError> {
        self.check_sync_authority(authority, entry)?;
        let entry_digest = digest(entry)?;
        let previous = self.accepted_balance_reviews.replace(allow.balances.clone());
        let result = self.sync_unit(|| {
            let key = self.require_sync_scope(&entry.scope)?;
            if let Some(saved) = self.saved_sync_answer(entry)? {
                return Ok(saved);
            }
            let answered: i64 = self.conn.query_row(
                "SELECT COUNT(*) FROM sync_applied WHERE scope_key=?1 AND sequence<?2",
                params![key, entry.sequence as i64],
                |r| r.get(0),
            )?;
            let waiting = held_earlier.iter().filter(|s| **s < entry.sequence).count() as u64;
            if answered as u64 + waiting != entry.sequence - 1 {
                return Err(SyncError::Held(SyncHold::OutOfOrder {
                    expected_sequence: self.first_unanswered(&key)?,
                }));
            }
            for dependency in &entry.dependencies {
                let applied: bool = self.conn.query_row(
                    "SELECT EXISTS(SELECT 1 FROM sync_applied WHERE scope_key=?1 AND operation_id=?2)",
                    params![key, dependency],
                    |r| r.get(0),
                )?;
                if !applied {
                    return Err(SyncError::Held(SyncHold::DependencyPending {
                        operation_id: dependency.clone(),
                    }));
                }
            }
            let local = map_action(&entry.action, |entity, reference| self.resolve_sync_reference(&key, entity, reference))?;
            let now = entry
                .recorded_at
                .parse::<chrono::NaiveDateTime>()
                .map_err(|_| SyncError::InvalidInput("invalid record time"))?;
            // Keeping the phone's version may already be how the computer has it.
            let mut nothing_to_do = false;
            if let Some(transaction) = target(&local) {
                let current = self.sync_transaction_snapshot(*transaction)?;
                if !allow.overwrite {
                    self.check_transaction_before(
                        &key,
                        &local,
                        entry.before.as_ref().ok_or(SyncError::InvalidInput("missing before-values"))?,
                        &current,
                    )?;
                } else {
                    match &local {
                        TransactionAction::Delete { .. } => nothing_to_do = current.deleted,
                        TransactionAction::Restore { .. } => nothing_to_do = !current.deleted,
                        TransactionAction::Edit { .. } if current.deleted => {
                            self.restore_transactions(&[*transaction])?;
                        }
                        _ => {}
                    }
                }
            }
            if let TransactionAction::Plan { plan } = &local {
                if let Some(name) = self.plan_name_taken(plan)? {
                    return Err(SyncError::Held(SyncHold::NameTaken { name }));
                }
                if let (Some(recorded), false) = (&entry.state, allow.overwrite) {
                    let now_there = self.plan_state(plan)?.unwrap_or_default();
                    let fields: Vec<String> = recorded
                        .keys()
                        .chain(now_there.keys())
                        .filter(|key| recorded.get(*key) != now_there.get(*key))
                        .cloned()
                        .collect::<std::collections::BTreeSet<_>>()
                        .into_iter()
                        .collect();
                    if !fields.is_empty() && !self.rest_already_so(plan)? {
                        return Err(SyncError::Held(SyncHold::FieldsChanged { fields }));
                    }
                }
            }
            let importing = match &local {
                TransactionAction::Plan { plan } if plan.op.is_import() => Some(plan),
                _ => None,
            };
            if let Some(plan) = importing
                && !allow.overwrite
                && !allow.skip_existing
            {
                let count = self.import_already_there(plan)?;
                if count > 0 {
                    return Err(SyncError::Held(SyncHold::AlreadyThere { count }));
                }
            }
            for output in &entry.outputs {
                let base: bool = self.conn.query_row(
                    "SELECT EXISTS(SELECT 1 FROM sync_base_rows WHERE scope_key=?1 AND entity=?2 AND row_id=?3)",
                    params![key, output.entity.name(), output.id.get()],
                    |r| r.get(0),
                )?;
                if base {
                    return Err(SyncError::InvalidInput("created output aliases the base copy"));
                }
            }
            let created = if nothing_to_do {
                Vec::new()
            } else {
                match importing {
                    Some(plan) => self.execute_import(plan, allow.skip_existing, now),
                    None => self.execute_sync_action(&local, now),
                }
                .map_err(|error| match error {
                    // The recorded values were valid on the phone; they don't fit what is here now.
                    SyncError::InvalidInput(_) | SyncError::Refused(_) => SyncError::Held(SyncHold::NoLongerFits),
                    other => other,
                })?
            };
            if created.iter().map(|o| (o.entity, o.slot)).collect::<Vec<_>>() != output_shape(&entry.action) {
                return Err(SyncError::InvalidInput("unexpected created outputs"));
            }
            let mut mappings = Vec::new();
            for (phone, mac) in entry.outputs.iter().zip(created) {
                self.conn.execute(
                    "INSERT INTO sync_id_maps(scope_key,entity,phone_id,producer,mac_id,slot) VALUES(?1,?2,?3,?4,?5,?6)",
                    params![key, phone.entity.name(), phone.id.get(), entry.operation_id, mac.id.get(), phone.slot],
                )?;
                mappings.push(SyncMappedOutput {
                    entity: phone.entity,
                    phone_id: phone.id,
                    mac_id: mac.id,
                    slot: phone.slot,
                });
            }
            let receipt = self.save_sync_answer(&key, entry, &entry_digest, mappings, false)?;
            if !commit {
                return Err(SyncError::DryRun);
            }
            Ok(receipt)
        });
        self.accepted_balance_reviews.replace(previous);
        match result {
            Ok(receipt) => Ok(SyncApplyOutcome::Applied(receipt)),
            Err(SyncError::DryRun) => Ok(SyncApplyOutcome::Applied(SyncReceipt {
                scope: entry.scope.clone(),
                operation_id: entry.operation_id.clone(),
                sequence: entry.sequence,
                entry_digest,
                outputs: vec![],
                discarded: false,
            })),
            Err(SyncError::Held(hold)) => Ok(SyncApplyOutcome::Held(hold)),
            Err(other) => Err(other),
        }
    }
    /// "Keep computer's": answers the entry for good without touching the data.
    pub(super) fn discard_sync_entry(&self, authority: &SyncAuthority, entry: &SyncEntry) -> Result<SyncReceipt, SyncError> {
        self.check_sync_authority(authority, entry)?;
        let entry_digest = digest(entry)?;
        self.sync_unit(|| {
            let key = self.require_sync_scope(&entry.scope)?;
            if let Some(saved) = self.saved_sync_answer(entry)? {
                return Ok(saved);
            }
            self.save_sync_answer(&key, entry, &entry_digest, vec![], true)
        })
    }
    fn save_sync_answer(
        &self,
        key: &str,
        entry: &SyncEntry,
        entry_digest: &str,
        outputs: Vec<SyncMappedOutput>,
        discarded: bool,
    ) -> Result<SyncReceipt, SyncError> {
        let receipt = SyncReceipt {
            scope: entry.scope.clone(),
            operation_id: entry.operation_id.clone(),
            sequence: entry.sequence,
            entry_digest: entry_digest.into(),
            outputs,
            discarded,
        };
        self.conn.execute(
            "INSERT INTO sync_applied(scope_key,operation_id,sequence,entry_digest,receipt_json) VALUES(?1,?2,?3,?4,?5)",
            params![
                key,
                entry.operation_id,
                entry.sequence as i64,
                entry_digest,
                serde_json::to_string(&receipt)?
            ],
        )?;
        self.conn.execute(
            "UPDATE sync_copies SET last_applied_sequence=MAX(last_applied_sequence,?1) WHERE scope_key=?2",
            params![entry.sequence as i64, key],
        )?;
        Ok(receipt)
    }
    fn first_unanswered(&self, key: &str) -> Result<u64, SyncError> {
        let first: i64 = self.conn.query_row(
            "SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM sync_applied WHERE scope_key=?1 AND sequence=1) THEN 1
             ELSE (SELECT MIN(a.sequence)+1 FROM sync_applied a WHERE a.scope_key=?1
                   AND NOT EXISTS(SELECT 1 FROM sync_applied b WHERE b.scope_key=?1 AND b.sequence=a.sequence+1)) END",
            [key],
            |r| r.get(0),
        )?;
        Ok(first as u64)
    }
    pub(super) fn discarded_sync_change(&self, key: &str, operation_id: &str) -> Result<bool, SyncError> {
        let raw: Option<String> = self
            .conn
            .query_row(
                "SELECT receipt_json FROM sync_applied WHERE scope_key=?1 AND operation_id=?2",
                params![key, operation_id],
                |r| r.get(0),
            )
            .optional()?;
        Ok(match raw {
            Some(raw) => serde_json::from_str::<SyncReceipt>(&raw)?.discarded,
            None => false,
        })
    }
    /// Marks one immutable entry answered, without deleting retry information or changing local row IDs.
    pub fn acknowledge_sync_transaction(&self, receipt: &SyncReceipt) -> Result<(), SyncError> {
        self.sync_unit(|| {
            let key = self.require_sync_scope(&receipt.scope)?;
            identifier(&receipt.operation_id)?;
            let (raw, earlier): (String, Option<String>) = self
                .conn
                .query_row(
                    "SELECT entry_json,receipt_json FROM sync_journal WHERE scope_key=?1 AND operation_id=?2",
                    params![key, receipt.operation_id],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?
                .ok_or(SyncError::InvalidInput("unknown acknowledgement"))?;
            let entry = SyncEntry::from_json(&raw)?;
            // A change given up has no outputs on the computer.
            let expected = if receipt.discarded { 0 } else { entry.outputs.len() };
            if entry.sequence != receipt.sequence || digest(&entry)? != receipt.entry_digest || expected != receipt.outputs.len() {
                return Err(SyncError::InvalidInput("acknowledgement does not match the change"));
            }
            for (original, mapped) in entry.outputs.iter().zip(&receipt.outputs) {
                if original.entity != mapped.entity || original.id != mapped.phone_id || original.slot != mapped.slot {
                    return Err(SyncError::InvalidInput("acknowledgement output mismatch"));
                }
            }
            if let Some(raw) = earlier {
                if serde_json::from_str::<SyncReceipt>(&raw)? != *receipt {
                    return Err(SyncError::OperationReuse);
                }
                return Ok(());
            }
            self.conn.execute(
                "UPDATE sync_journal SET acknowledged=1,receipt_json=?1 WHERE scope_key=?2 AND operation_id=?3",
                params![serde_json::to_string(receipt)?, key, receipt.operation_id],
            )?;
            Ok(())
        })
    }
}
