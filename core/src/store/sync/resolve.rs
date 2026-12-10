//! Conflicts: which changes wait, what the person is asked, and how their answer is applied.
use super::{actions::map_snapshot, schema::digest, validation::target, *};

/// What the person's choice lets a change do beyond an ordinary apply.
#[derive(Default)]
pub(super) struct Allow {
    /// Apply over values that changed on the computer.
    pub overwrite: bool,
    /// Accounts whose saved balance may be left as it is.
    pub balances: Vec<i64>,
    /// An import leaves the rows the computer already has.
    pub skip_existing: bool,
}
impl Allow {
    /// Widens what is allowed by the one hold the person accepted. False if it can't be accepted.
    fn accept(&mut self, hold: &SyncHold) -> bool {
        match hold {
            SyncHold::FieldsChanged { .. } | SyncHold::AlreadyThere { .. } if !self.overwrite => self.overwrite = true,
            SyncHold::BalanceReview { review } if !review.integrity && !self.balances.contains(&review.account_id.get()) => {
                self.balances.push(review.account_id.get())
            }
            _ => return false,
        }
        true
    }
}

type Item = (SyncEntity, i64, Option<String>);

/// The items an entry changes; a held entry makes later ones that change the same item wait.
fn touched(entry: &SyncEntry) -> Vec<Item> {
    if let TransactionAction::Plan { plan } = &entry.action {
        let mut items: Vec<Item> = plan
            .refs
            .iter()
            .filter(|(role, _)| {
                // Assigning someone doesn't change them; renaming or removing them does.
                !matches!(role, super::PlanRole::Member) || matches!(plan.op, super::PlanOp::MemberRename | super::PlanOp::MemberDelete)
            })
            .map(|(role, r)| (role.entity(), r.id.get(), r.created_by.clone()))
            .collect();
        items.extend(entry.outputs.iter().map(|o| (o.entity, o.id.get(), Some(entry.operation_id.clone()))));
        return items;
    }
    match target(&entry.action) {
        Some(reference) => vec![(SyncEntity::Transaction, reference.id.get(), reference.created_by.clone())],
        None => entry
            .outputs
            .iter()
            .filter(|o| o.entity == SyncEntity::Transaction)
            .map(|o| (o.entity, o.id.get(), Some(entry.operation_id.clone())))
            .collect(),
    }
}

fn yes_no(value: bool) -> String {
    if value { "Yes" } else { "No" }.into()
}

impl Store {
    /// Applies a phone's changes in order. A held change makes later changes to the same item wait;
    /// the rest go through. `before_change` runs once, before the first write to the data.
    pub fn replay_sync_batch(
        &self,
        authority: &SyncAuthority,
        entries: &[SyncEntry],
        choices: &[SyncChoice],
        before_change: &mut dyn FnMut() -> Result<(), String>,
    ) -> Result<Vec<SyncBatchItem>, SyncError> {
        if entries.len() > MAX_SYNC_BATCH || choices.len() > MAX_SYNC_BATCH {
            return Err(SyncError::LimitExceeded);
        }
        if entries.windows(2).any(|w| w[0].sequence >= w[1].sequence || w[0].scope != w[1].scope) {
            return Err(SyncError::InvalidInput("changes are out of order"));
        }
        let mut items = Vec::new();
        let mut blocked = std::collections::BTreeMap::<Item, String>::new();
        let mut held = Vec::new();
        let mut backed_up = false;
        for entry in entries {
            let outcome = self.batch_outcome(authority, entry, choices, &blocked, &held, &mut backed_up, before_change);
            let outcome = match outcome {
                Ok(outcome) => outcome,
                // Earlier entries are saved, so their answers still go back; a retry finds the rest.
                Err(error) if items.is_empty() || matches!(error, SyncError::BackupFailed) => return Err(error),
                Err(_) => break,
            };
            let root = match &outcome {
                SyncItemOutcome::Applied(_) => None,
                SyncItemOutcome::Held(_) => Some(entry.operation_id.clone()),
                SyncItemOutcome::Waiting { on } => Some(on.clone()),
            };
            if let Some(root) = root {
                held.push(entry.sequence);
                for item in touched(entry) {
                    blocked.entry(item).or_insert_with(|| root.clone());
                }
            }
            items.push(SyncBatchItem {
                operation_id: entry.operation_id.clone(),
                sequence: entry.sequence,
                outcome,
            });
        }
        Ok(items)
    }

    #[allow(clippy::too_many_arguments)]
    fn batch_outcome(
        &self,
        authority: &SyncAuthority,
        entry: &SyncEntry,
        choices: &[SyncChoice],
        blocked: &std::collections::BTreeMap<Item, String>,
        held: &[u64],
        backed_up: &mut bool,
        before_change: &mut dyn FnMut() -> Result<(), String>,
    ) -> Result<SyncItemOutcome, SyncError> {
        if let Some(saved) = self.saved_sync_answer(entry)? {
            return Ok(SyncItemOutcome::Applied(saved));
        }
        if let Some(on) = touched(entry).iter().find_map(|item| blocked.get(item)) {
            return Ok(SyncItemOutcome::Waiting { on: on.clone() });
        }
        // Something this entry builds on is itself waiting.
        let waiting_on = |dependency: &String| {
            let producer = |item: &Item| item.2.as_ref() == Some(dependency);
            blocked.iter().find(|(item, _)| producer(item)).map(|(_, root)| root.clone())
        };
        if let Some(on) = entry.dependencies.iter().find_map(waiting_on) {
            return Ok(SyncItemOutcome::Waiting { on });
        }
        let choice = choices.iter().find(|c| c.operation_id == entry.operation_id);
        let computers = choice.is_some_and(|c| c.keep == SyncKeep::Computer);
        // For an import, "the computer's" means its rows stay and only the missing ones are added.
        let import = matches!(&entry.action, TransactionAction::Plan { plan } if plan.op.adds_the_rest());
        if computers && !import {
            return Ok(SyncItemOutcome::Applied(self.discard_sync_entry(authority, entry)?));
        }
        let mut allow = Allow::default();
        loop {
            let mut outcome = self.replay_sync_entry(authority, entry, &allow, held, false)?;
            if matches!(outcome, SyncApplyOutcome::Applied(_)) {
                if !*backed_up {
                    before_change().map_err(|_| SyncError::BackupFailed)?;
                    *backed_up = true;
                }
                outcome = self.replay_sync_entry(authority, entry, &allow, held, true)?;
            }
            let hold = match outcome {
                SyncApplyOutcome::Applied(receipt) => return Ok(SyncItemOutcome::Applied(receipt)),
                SyncApplyOutcome::Held(hold) => hold,
            };
            let conflict = self.sync_conflict(entry, hold)?;
            if computers {
                if !matches!(conflict.hold, SyncHold::AlreadyThere { .. }) || allow.skip_existing {
                    return Ok(SyncItemOutcome::Applied(self.discard_sync_entry(authority, entry)?));
                }
                if choice.is_some_and(|c| c.seen.contains(&conflict.token)) {
                    allow.skip_existing = true;
                    continue;
                }
                return Ok(SyncItemOutcome::Held(conflict));
            }
            // Only a version the person was actually shown is applied over.
            let agreed = conflict.can_keep_phone && choice.is_some_and(|c| c.seen.contains(&conflict.token));
            if !(agreed && allow.accept(&conflict.hold)) {
                return Ok(SyncItemOutcome::Held(conflict));
            }
        }
    }

    /// What to show the person about a held entry, from what the computer has now.
    fn sync_conflict(&self, entry: &SyncEntry, hold: SyncHold) -> Result<SyncConflict, SyncError> {
        let key = self.require_sync_scope(&entry.scope)?;
        let resolve = |entity, reference: &SyncReference| self.resolve_sync_reference(&key, entity, reference).ok();
        let current = target(&entry.action)
            .and_then(|reference| resolve(SyncEntity::Transaction, reference))
            .and_then(|id| self.sync_transaction_snapshot(id).ok());
        let can_keep_phone = match &hold {
            SyncHold::FieldsChanged { .. } if matches!(entry.action, TransactionAction::Plan { .. }) => true,
            SyncHold::FieldsChanged { .. } => current.as_ref().is_some_and(|c| !c.linked),
            SyncHold::BalanceReview { review } => !review.integrity,
            // An account can't hold one symbol twice, so there is no adding the phone's anyway.
            SyncHold::AlreadyThere { .. } => {
                matches!(&entry.action, TransactionAction::Plan { plan } if plan.op == super::PlanOp::TransactionImport)
            }
            _ => false,
        };
        let conflicting = match &hold {
            SyncHold::FieldsChanged { fields } => fields.as_slice(),
            _ => &[],
        };
        let mut rows = self.sync_change_rows(entry, current.as_ref(), conflicting, &resolve)?;
        if let SyncHold::NameTaken { .. } = &hold {
            rows.iter_mut()
                .filter(|r| r.label == "Name")
                .for_each(|r| r.computer = "Already used".into());
        }
        if matches!(hold, SyncHold::BalanceReview { .. }) {
            rows.push(SyncConflictRow {
                label: "Saved balance".into(),
                phone: "Add the change and leave the saved balance as it is".into(),
                computer: "Nothing changes".into(),
                money: false,
            });
        }
        let token = digest(&(&hold, &current))?;
        Ok(SyncConflict {
            title: self.sync_change_title(entry, current.as_ref()),
            hold,
            rows,
            can_keep_phone,
            token,
        })
    }

    fn sync_change_title(&self, entry: &SyncEntry, current: Option<&TransactionSnapshot<i64>>) -> String {
        match &entry.action {
            TransactionAction::Plan { plan } => super::plan::title(plan, entry.state.as_ref()),
            TransactionAction::Create { draft, .. } => draft.description.clone(),
            _ => current
                .map(|c| c.description.clone())
                .or_else(|| entry.before.as_ref().map(|b| b.description.clone()))
                .unwrap_or_default(),
        }
    }

    /// A transaction's values in words, by the field names conflicts are reported with.
    fn sync_field_values(&self, value: &TransactionSnapshot<i64>) -> Vec<(&'static str, &'static str, String, bool)> {
        let name = |entity: SyncEntity, id: i64| {
            self.conn
                .query_row(&format!("SELECT name FROM {} WHERE id=?1", entity.table()), [id], |r| {
                    r.get::<_, String>(0)
                })
                .unwrap_or_else(|_| "Unknown".into())
        };
        let none = || "None".to_string();
        let splits = value
            .splits
            .iter()
            .map(|s| format!("{} {}", s.category.as_deref().unwrap_or("Uncategorized"), s.amount))
            .collect::<Vec<_>>()
            .join(", ");
        vec![
            ("account", "Account", name(SyncEntity::Account, value.account), false),
            ("date", "Date", value.date.clone(), false),
            ("description", "Description", value.description.clone(), false),
            ("amount", "Amount", value.amount.clone(), true),
            (
                "principal",
                "Principal part",
                value.principal.clone().unwrap_or_else(none),
                value.principal.is_some(),
            ),
            ("category", "Category", value.category.clone().unwrap_or_else(none), false),
            (
                "member",
                "Person",
                value.member.map(|id| name(SyncEntity::Member, id)).unwrap_or_else(none),
                false,
            ),
            ("notes", "Notes", value.notes.clone().unwrap_or_else(none), false),
            ("splits", "Split", if splits.is_empty() { none() } else { splits }, false),
            ("tags", "Tags", if value.tags.is_empty() { none() } else { value.tags.join(", ") }, false),
            ("excluded_from_budget", "Left out of budget", yes_no(value.excluded_from_budget), false),
            ("cleared", "Cleared", yes_no(value.cleared), false),
        ]
    }

    /// One row per field the change is about: the phone's value and, when known, the computer's.
    fn sync_change_rows(
        &self,
        entry: &SyncEntry,
        current: Option<&TransactionSnapshot<i64>>,
        conflicting: &[String],
        resolve: &dyn Fn(SyncEntity, &SyncReference) -> Option<i64>,
    ) -> Result<Vec<SyncConflictRow>, SyncError> {
        let id_of = |entity, reference: &SyncReference| resolve(entity, reference).unwrap_or(0);
        let before = entry
            .before
            .as_ref()
            .map(|b| map_snapshot(b, |entity, reference| Ok::<_, SyncError>(id_of(entity, reference))))
            .transpose()?;
        let computer = current.map(|c| self.sync_field_values(c)).unwrap_or_default();
        let computer_value = |field: &str| computer.iter().find(|v| v.0 == field).map(|v| v.2.clone()).unwrap_or_default();
        let row = |label: &str, phone: String, computer: String, money: bool| SyncConflictRow {
            label: label.into(),
            phone,
            computer,
            money,
        };
        let whole = |phone: &str| {
            row(
                "Transaction",
                phone.into(),
                current
                    .map(|c| if c.deleted { "Deleted" } else { "Kept" }.to_string())
                    .unwrap_or_default(),
                false,
            )
        };
        let rows = match &entry.action {
            TransactionAction::Plan { plan } => {
                let local = plan.refs.iter().map(|(role, r)| (*role, id_of(role.entity(), r))).collect();
                let local = super::PlanAction {
                    op: plan.op,
                    refs: local,
                    values: plan.values.clone(),
                };
                self.plan_rows(&local, entry.state.as_ref())
            }
            TransactionAction::Create { account, draft } => {
                let after = TransactionSnapshot {
                    account: id_of(SyncEntity::Account, account),
                    date: draft.date.clone(),
                    description: draft.description.clone(),
                    amount: draft.amount.clone(),
                    principal: None,
                    category: draft.category.clone(),
                    member: draft.member.as_ref().map(|r| id_of(SyncEntity::Member, r)),
                    notes: draft.notes.clone(),
                    splits: draft.splits.clone(),
                    tags: draft.tags.clone(),
                    excluded_from_budget: false,
                    cleared: false,
                    deleted: false,
                    settled: false,
                    linked: false,
                };
                self.sync_field_values(&after)
                    .into_iter()
                    .filter(|v| !matches!(v.0, "excluded_from_budget" | "cleared") && v.2 != "None")
                    .map(|v| row(v.1, v.2, "Not added yet".into(), v.3))
                    .collect()
            }
            TransactionAction::Edit { patch, .. } => {
                let mut after = before.clone().ok_or(SyncError::InvalidInput("missing before-values"))?;
                let mut changed = Vec::new();
                macro_rules! set {
                    ($field:ident, $name:literal) => {
                        if let Some(value) = &patch.$field {
                            after.$field = value.clone();
                            changed.push($name);
                        }
                    };
                }
                set!(date, "date");
                set!(description, "description");
                set!(amount, "amount");
                set!(splits, "splits");
                set!(tags, "tags");
                set!(excluded_from_budget, "excluded_from_budget");
                set!(cleared, "cleared");
                if let Some(account) = &patch.account {
                    after.account = id_of(SyncEntity::Account, account);
                    changed.push("account");
                }
                if let FieldChange::Set(value) = &patch.principal {
                    after.principal = value.clone();
                    changed.push("principal");
                }
                if let FieldChange::Set(value) = &patch.category {
                    after.category = value.clone();
                    changed.push("category");
                }
                if let FieldChange::Set(value) = &patch.member {
                    after.member = value.as_ref().map(|r| id_of(SyncEntity::Member, r));
                    changed.push("member");
                }
                if let FieldChange::Set(value) = &patch.notes {
                    after.notes = value.clone();
                    changed.push("notes");
                }
                let mut rows: Vec<_> = self
                    .sync_field_values(&after)
                    .into_iter()
                    .filter(|v| changed.contains(&v.0) || conflicting.iter().any(|f| f == v.0))
                    .map(|v| row(v.1, v.2, computer_value(v.0), v.3))
                    .collect();
                if current.is_some_and(|c| c.deleted) {
                    rows.insert(0, whole("Kept"));
                }
                rows
            }
            TransactionAction::Delete { .. } | TransactionAction::Restore { .. } => {
                let delete = matches!(entry.action, TransactionAction::Delete { .. });
                let mut rows = vec![whole(if delete { "Deleted" } else { "Restored" })];
                if let Some(before) = &before {
                    rows.extend(
                        self.sync_field_values(before)
                            .into_iter()
                            .filter(|v| matches!(v.0, "date" | "amount") || conflicting.iter().any(|f| f == v.0))
                            .map(|v| row(v.1, v.2, computer_value(v.0), v.3)),
                    );
                }
                rows
            }
        };
        Ok(rows)
    }

    /// The changes still on this phone, described from its own data.
    pub fn describe_pending_sync_changes(&self) -> Result<Vec<SyncUnsent>, SyncError> {
        let Some(scope) = self.issued_sync_scope()? else {
            return Ok(Vec::new());
        };
        // On the phone a reference's number is already its own row.
        let own = |_: SyncEntity, reference: &SyncReference| Some(reference.id.get());
        self.pending_sync_entries(&scope, MAX_SYNC_BATCH)?
            .iter()
            .map(|entry| {
                let mut rows = self.sync_change_rows(entry, None, &[], &own)?;
                rows.iter_mut().for_each(|r| r.computer.clear());
                Ok(SyncUnsent {
                    title: self.sync_change_title(entry, None),
                    rows,
                })
            })
            .collect()
    }

    /// Gives up the phone's unsent changes, for when the computer can't accept them. The copy still
    /// shows them until it is replaced.
    pub fn discard_pending_sync_changes(&self) -> Result<usize, SyncError> {
        Ok(self.even_if_view_only(|| self.conn.execute("UPDATE sync_journal SET acknowledged=1 WHERE acknowledged=0", []))?)
    }
}
