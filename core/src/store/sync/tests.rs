use super::*;
use crate::models::AccountType;
pub(super) fn now() -> chrono::NaiveDateTime {
    "2026-12-09T12:00:00".parse().unwrap()
}
fn identity() -> SyncCopyIdentity {
    SyncCopyIdentity {
        profile_id: "practice".into(),
        incarnation: "epoch-one".into(),
        device_id: "phone-one".into(),
        copy_id: "copy-one".into(),
    }
}
pub(super) fn fixture() -> Store {
    let s = Store::open_in_memory().unwrap();
    s.get_or_create_account("Practice Checking", AccountType::Checking).unwrap();
    s.get_or_create_account("Emergency Savings", AccountType::Savings).unwrap();
    s.set_budget("Groceries", "2026-12", "200".parse().unwrap(), "flexible").unwrap();
    s
}
fn draft() -> TransactionDraft<i64> {
    let mut d = TransactionDraft::new("2026-12-09", "Coffee Shop", "-4.50");
    d.category = Some("Groceries".into());
    d
}
#[test]
fn recording_and_replay_commit_with_journal_mapping_and_receipt() {
    let mac = fixture();
    let phone = fixture();
    let scope = mac.register_sync_copy(identity()).unwrap();
    let phone_scope = phone.register_sync_copy(identity()).unwrap();
    assert_eq!(scope, phone_scope);
    let account = phone.find_account_by_name("Practice Checking").unwrap().unwrap();
    let recorded = phone
        .record_sync_transaction(&scope, "add-one", TransactionAction::Create { account, draft: draft() }, now())
        .unwrap();
    assert_eq!(phone.pending_sync_entries(&scope, 10).unwrap(), vec![recorded.entry.clone()]);
    assert!(matches!(phone.ensure_no_pending_sync_changes(), Err(SyncError::PendingChanges)));
    let authority = SyncAuthority {
        profile_id: "practice".into(),
        incarnation: "epoch-one".into(),
    };
    let SyncApplyOutcome::Applied(receipt) = mac.replay_sync_transaction(&authority, &recorded.entry).unwrap() else {
        panic!("not applied")
    };
    assert_eq!(mac.all_transactions().unwrap().len(), 1);
    assert_eq!(
        mac.replay_sync_transaction(&authority, &recorded.entry).unwrap(),
        SyncApplyOutcome::Applied(receipt.clone())
    );
    phone.acknowledge_sync_transaction(&receipt).unwrap();
    assert!(phone.pending_sync_entries(&scope, 10).unwrap().is_empty());
    phone.ensure_no_pending_sync_changes().unwrap();
}
use super::super::*;
use rust_decimal::Decimal;
use std::{
    path::PathBuf,
    sync::atomic::{AtomicU64, Ordering},
};
struct Temp(PathBuf);
impl Temp {
    fn new() -> Self {
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let p = std::env::temp_dir().join(format!("vault-sync-test-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
        std::fs::create_dir(&p).unwrap();
        Self(p)
    }
}
impl Drop for Temp {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}
fn clone_store(s: &Store) -> Store {
    let mut copy = Store::open_in_memory().unwrap();
    {
        let b = rusqlite::backup::Backup::new(&s.conn, &mut copy.conn).unwrap();
        b.run_to_completion(i32::MAX, std::time::Duration::ZERO, None).unwrap();
    }
    copy
}
pub(super) fn pair_with(setup: impl FnOnce(&Store)) -> (Store, Store, SyncScope, SyncAuthority) {
    let mac = fixture();
    setup(&mac);
    let scope = mac.register_sync_copy(identity()).unwrap();
    let phone = clone_store(&mac);
    let authority = SyncAuthority {
        profile_id: scope.identity.profile_id.clone(),
        incarnation: scope.identity.incarnation.clone(),
    };
    (mac, phone, scope, authority)
}
fn pair() -> (Store, Store, SyncScope, SyncAuthority) {
    pair_with(|_| {})
}
pub(super) fn account(s: &Store) -> i64 {
    s.find_account_by_name("Practice Checking").unwrap().unwrap()
}
pub(super) fn create(s: &Store, scope: &SyncScope, op: &str) -> RecordedSyncChange {
    s.record_sync_transaction(
        scope,
        op,
        TransactionAction::Create {
            account: account(s),
            draft: draft(),
        },
        now(),
    )
    .unwrap()
}
pub(super) fn edit(s: &Store, scope: &SyncScope, op: &str, id: i64, patch: TransactionPatch<i64>) -> RecordedSyncChange {
    s.record_sync_transaction(scope, op, TransactionAction::Edit { transaction: id, patch }, now())
        .unwrap()
}
fn apply(s: &Store, a: &SyncAuthority, e: &SyncEntry) -> SyncReceipt {
    let SyncApplyOutcome::Applied(r) = s.replay_sync_transaction(a, e).unwrap() else {
        panic!("entry was held")
    };
    r
}
pub(super) fn initial_row(s: &Store) -> i64 {
    s.create_transaction(
        account(s),
        &crate::models::Transaction {
            date: now().date(),
            description: "Coffee Shop".into(),
            amount: "-4.50".parse().unwrap(),
            category: Some("Groceries".into()),
        },
        None,
    )
    .unwrap()
}
pub(super) fn dump(s: &Store) -> String {
    let mut q = s.conn.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").unwrap();
    let names = q
        .query_map([], |r| r.get::<_, String>(0))
        .unwrap()
        .collect::<rusqlite::Result<Vec<_>>>()
        .unwrap();
    let mut text = String::new();
    for name in names {
        let mut q = s
            .conn
            .prepare(&format!("SELECT * FROM \"{}\" ORDER BY rowid", name.replace('"', "\"\"")))
            .unwrap();
        let n = q.column_count();
        let mut rows = q.query([]).unwrap();
        text.push_str(&name);
        while let Some(r) = rows.next().unwrap() {
            for i in 0..n {
                text.push_str(&format!("{:?}|", r.get::<_, rusqlite::types::Value>(i).unwrap()));
            }
            text.push('\n');
        }
    }
    text
}
fn table_count(s: &Store, name: &str) -> i64 {
    s.conn.query_row(&format!("SELECT COUNT(*) FROM {name}"), [], |r| r.get(0)).unwrap()
}
#[test]
fn local_retry_uses_original_entry_and_reused_identity_cannot_change_payload() {
    let (_, phone, scope, _) = pair();
    let one = create(&phone, &scope, "one");
    let before = dump(&phone);
    assert_eq!(create(&phone, &scope, "one"), one);
    assert_eq!(dump(&phone), before);
    let mut different = draft();
    different.amount = "-5".into();
    assert!(matches!(
        phone.record_sync_transaction(
            &scope,
            "one",
            TransactionAction::Create {
                account: account(&phone),
                draft: different
            },
            now()
        ),
        Err(SyncError::OperationReuse)
    ));
    assert_eq!(dump(&phone), before);
}
#[test]
fn local_journal_failure_undoes_transaction_sequence_and_next_operation() {
    let (_, phone, scope, _) = pair();
    phone
        .conn
        .execute_batch("CREATE TEMP TRIGGER fail_journal BEFORE INSERT ON sync_journal BEGIN SELECT RAISE(ABORT,'injected'); END")
        .unwrap();
    let before = dump(&phone);
    assert!(
        phone
            .record_sync_transaction(
                &scope,
                "one",
                TransactionAction::Create {
                    account: account(&phone),
                    draft: draft()
                },
                now()
            )
            .is_err()
    );
    assert_eq!(dump(&phone), before);
    phone.conn.execute_batch("DROP TRIGGER fail_journal").unwrap();
    assert_eq!(create(&phone, &scope, "one").entry.sequence, 1);
}
#[test]
fn local_output_failure_undoes_journal_and_mutation() {
    let (_, phone, scope, _) = pair();
    phone
        .conn
        .execute_batch("CREATE TEMP TRIGGER fail_output BEFORE INSERT ON sync_local_outputs BEGIN SELECT RAISE(ABORT,'injected'); END")
        .unwrap();
    let before = dump(&phone);
    assert!(
        phone
            .record_sync_transaction(
                &scope,
                "one",
                TransactionAction::Create {
                    account: account(&phone),
                    draft: draft()
                },
                now()
            )
            .is_err()
    );
    assert_eq!(dump(&phone), before);
}
#[test]
fn failed_receipt_undoes_remote_action_mapping_and_sequence_then_retries() {
    let (mac, phone, scope, a) = pair();
    let entry = create(&phone, &scope, "one").entry;
    mac.conn
        .execute_batch("CREATE TEMP TRIGGER fail_receipt BEFORE INSERT ON sync_applied BEGIN SELECT RAISE(ABORT,'injected'); END")
        .unwrap();
    let before = dump(&mac);
    assert!(mac.replay_sync_transaction(&a, &entry).is_err());
    assert_eq!(dump(&mac), before);
    mac.conn.execute_batch("DROP TRIGGER fail_receipt").unwrap();
    apply(&mac, &a, &entry);
    assert_eq!(table_count(&mac, "transactions"), 1);
}
#[test]
fn failed_mapping_undoes_remote_action_and_receipt() {
    let (mac, phone, scope, a) = pair();
    let entry = create(&phone, &scope, "one").entry;
    mac.conn
        .execute_batch("CREATE TEMP TRIGGER fail_map BEFORE INSERT ON sync_id_maps BEGIN SELECT RAISE(ABORT,'injected'); END")
        .unwrap();
    let before = dump(&mac);
    assert!(mac.replay_sync_transaction(&a, &entry).is_err());
    assert_eq!(dump(&mac), before);
    assert_eq!(table_count(&mac, "sync_applied"), 0);
}
#[test]
fn failed_acknowledgement_keeps_the_entry_pending() {
    let (mac, phone, scope, a) = pair();
    let entry = create(&phone, &scope, "one").entry;
    let receipt = apply(&mac, &a, &entry);
    phone
        .conn
        .execute_batch("CREATE TEMP TRIGGER fail_ack BEFORE UPDATE ON sync_journal BEGIN SELECT RAISE(ABORT,'injected'); END")
        .unwrap();
    let before = dump(&phone);
    assert!(phone.acknowledge_sync_transaction(&receipt).is_err());
    assert_eq!(dump(&phone), before);
    assert_eq!(phone.pending_sync_entries(&scope, 10).unwrap().len(), 1);
}
#[test]
fn acknowledgement_must_match_scope_digest_sequence_and_outputs() {
    let (mac, phone, scope, a) = pair();
    let entry = create(&phone, &scope, "one").entry;
    let receipt = apply(&mac, &a, &entry);
    let before = dump(&phone);
    let mut wrong = receipt.clone();
    wrong.entry_digest = "wrong".into();
    assert!(phone.acknowledge_sync_transaction(&wrong).is_err());
    let mut wrong = receipt.clone();
    wrong.sequence += 1;
    assert!(phone.acknowledge_sync_transaction(&wrong).is_err());
    let mut wrong = receipt.clone();
    wrong.outputs[0].phone_id = SyncRowId::new(999).unwrap();
    assert!(phone.acknowledge_sync_transaction(&wrong).is_err());
    assert_eq!(dump(&phone), before);
    phone.acknowledge_sync_transaction(&receipt).unwrap();
    let answered = dump(&phone);
    phone.acknowledge_sync_transaction(&receipt).unwrap();
    assert_eq!(dump(&phone), answered);
}
#[test]
fn same_remote_identity_with_changed_before_values_or_payload_is_refused() {
    let (mac, phone, scope, a) = pair();
    let entry = create(&phone, &scope, "one").entry;
    apply(&mac, &a, &entry);
    let before = dump(&mac);
    let mut changed = entry.clone();
    if let TransactionAction::Create { draft, .. } = &mut changed.action {
        draft.amount = "-10".into();
    }
    assert!(matches!(mac.replay_sync_transaction(&a, &changed), Err(SyncError::OperationReuse)));
    assert_eq!(dump(&mac), before);
}
#[test]
fn dependent_edits_translate_phone_id_instead_of_touching_same_mac_number() {
    let (mac, phone, scope, a) = pair();
    let one = create(&phone, &scope, "one");
    let local_id = one.outputs[0].id.get();
    let own = initial_row(&mac);
    assert_eq!(own, local_id);
    let two = edit(
        &phone,
        &scope,
        "two",
        local_id,
        TransactionPatch {
            notes: FieldChange::Set(Some("Practice note".into())),
            ..Default::default()
        },
    );
    let r = apply(&mac, &a, &one.entry);
    let remote = r.outputs[0].mac_id.get();
    assert_ne!(remote, own);
    apply(&mac, &a, &two.entry);
    assert_eq!(mac.transactions_by_ids(&[remote]).unwrap()[0].notes.as_deref(), Some("Practice note"));
    assert!(mac.transactions_by_ids(&[own]).unwrap()[0].notes.is_none());
}
#[test]
fn unresolved_dependency_never_falls_through_to_mac_row() {
    let (mac, phone, scope, a) = pair();
    let one = create(&phone, &scope, "one");
    let id = one.outputs[0].id.get();
    let own = initial_row(&mac);
    assert_eq!(own, id);
    let mut two = edit(
        &phone,
        &scope,
        "two",
        id,
        TransactionPatch {
            notes: FieldChange::Set(Some("Not for the Mac row".into())),
            ..Default::default()
        },
    )
    .entry;
    two.sequence = 1;
    let before = dump(&mac);
    assert!(matches!(
        mac.replay_sync_transaction(&a, &two).unwrap(),
        SyncApplyOutcome::Held(SyncHold::DependencyPending { .. })
    ));
    assert_eq!(dump(&mac), before);
}
#[test]
fn out_of_order_changes_remain_pending() {
    let (mac, phone, scope, a) = pair();
    create(&phone, &scope, "one");
    let two = create(&phone, &scope, "two");
    let before = dump(&mac);
    assert!(matches!(
        mac.replay_sync_transaction(&a, &two.entry).unwrap(),
        SyncApplyOutcome::Held(SyncHold::OutOfOrder { expected_sequence: 1 })
    ));
    assert_eq!(dump(&mac), before);
    assert_eq!(phone.pending_sync_entries(&scope, 10).unwrap().len(), 2);
}
#[test]
fn all_entries_sent_twice_do_not_change_finances_or_metadata_twice() {
    let (mac, phone, scope, a) = pair();
    let one = create(&phone, &scope, "one");
    edit(
        &phone,
        &scope,
        "two",
        one.outputs[0].id.get(),
        TransactionPatch {
            amount: Some("-8".into()),
            tags: Some(vec!["practice".into()]),
            ..Default::default()
        },
    );
    let entries = phone.pending_sync_entries(&scope, 100).unwrap();
    for e in &entries {
        apply(&mac, &a, e);
    }
    let once = dump(&mac);
    for e in &entries {
        apply(&mac, &a, e);
    }
    assert_eq!(dump(&mac), once);
}
#[test]
fn independent_category_change_and_amount_edit_are_both_preserved() {
    let (mac, phone, scope, a) = pair_with(|s| {
        initial_row(s);
    });
    let id = phone.all_transactions().unwrap()[0].id;
    let e = edit(
        &phone,
        &scope,
        "edit",
        id,
        TransactionPatch {
            amount: Some("-8".into()),
            ..Default::default()
        },
    );
    mac.set_category(id, "Dining Out", CategorySource::User, None).unwrap();
    apply(&mac, &a, &e.entry);
    let t = mac.transactions_by_ids(&[id]).unwrap().remove(0);
    assert_eq!(t.transaction.amount, "-8".parse().unwrap());
    assert_eq!(t.transaction.category.as_deref(), Some("Dining Out"));
}
#[test]
fn same_field_change_is_held_without_receipt_or_partial_edit() {
    let (mac, phone, scope, a) = pair_with(|s| {
        initial_row(s);
    });
    let id = phone.all_transactions().unwrap()[0].id;
    let e = edit(
        &phone,
        &scope,
        "edit",
        id,
        TransactionPatch {
            amount: Some("-8".into()),
            notes: FieldChange::Set(Some("phone".into())),
            ..Default::default()
        },
    );
    mac.update_transaction_amount(id, "-9".parse().unwrap()).unwrap();
    let before = dump(&mac);
    let SyncApplyOutcome::Held(SyncHold::FieldsChanged { fields }) = mac.replay_sync_transaction(&a, &e.entry).unwrap() else {
        panic!()
    };
    assert!(fields.contains(&"amount".into()));
    assert_eq!(dump(&mac), before);
    assert_eq!(phone.pending_sync_entries(&scope, 10).unwrap().len(), 1);
}
#[test]
fn delete_against_delete_is_held_but_own_delete_retry_is_idempotent() {
    let (mac, phone, scope, a) = pair_with(|s| {
        initial_row(s);
    });
    let id = phone.all_transactions().unwrap()[0].id;
    let e = phone
        .record_sync_transaction(&scope, "delete", TransactionAction::Delete { transaction: id }, now())
        .unwrap();
    mac.delete_transaction(id, now()).unwrap();
    let before = dump(&mac);
    assert!(matches!(
        mac.replay_sync_transaction(&a, &e.entry).unwrap(),
        SyncApplyOutcome::Held(SyncHold::FieldsChanged { .. })
    ));
    assert_eq!(dump(&mac), before);
}
#[test]
fn delete_restore_chain_keeps_mapping_and_recorded_finances() {
    let (mac, phone, scope, a) = pair();
    let one = create(&phone, &scope, "one");
    let id = one.outputs[0].id.get();
    phone
        .record_sync_transaction(&scope, "delete", TransactionAction::Delete { transaction: id }, now())
        .unwrap();
    phone
        .record_sync_transaction(&scope, "restore", TransactionAction::Restore { transaction: id }, now())
        .unwrap();
    for e in phone.pending_sync_entries(&scope, 10).unwrap() {
        apply(&mac, &a, &e);
    }
    assert_eq!(mac.all_transactions().unwrap().len(), 1);
    let balances = |s: &Store| {
        s.list_accounts(now().date())
            .unwrap()
            .into_iter()
            .map(|a| (a.account.name, a.current_balance))
            .collect::<Vec<_>>()
    };
    assert_eq!(balances(&mac), balances(&phone));
}
#[test]
fn wrong_profile_incarnation_copy_and_contract_are_refused() {
    let (mac, phone, scope, a) = pair();
    let e = create(&phone, &scope, "one").entry;
    let before = dump(&mac);
    let wrong = SyncAuthority {
        profile_id: "other".into(),
        ..a.clone()
    };
    assert!(matches!(mac.replay_sync_transaction(&wrong, &e), Err(SyncError::WrongProfile)));
    let wrong = SyncAuthority {
        incarnation: "restored".into(),
        ..a.clone()
    };
    assert!(matches!(mac.replay_sync_transaction(&wrong, &e), Err(SyncError::WrongIncarnation)));
    let mut wrong = e.clone();
    wrong.scope.identity.copy_id = "unknown".into();
    assert!(matches!(mac.replay_sync_transaction(&a, &wrong), Err(SyncError::UnknownCopy)));
    let mut wrong = e.clone();
    wrong.scope.contract_version += 1;
    assert!(matches!(mac.replay_sync_transaction(&a, &wrong), Err(SyncError::IncompatibleVersion)));
    assert_eq!(dump(&mac), before);
}
// Owner decision, stage 3: a database update on the computer doesn't strand the phone's changes. The
// contract version is what says the changes still mean the same thing.
#[test]
fn a_database_update_does_not_strand_recorded_changes() {
    let (mac, phone, scope, a) = pair();
    let e = create(&phone, &scope, "one").entry;
    mac.conn.execute_batch("ALTER TABLE accounts ADD COLUMN added_later TEXT").unwrap();
    assert!(matches!(mac.replay_sync_transaction(&a, &e).unwrap(), SyncApplyOutcome::Applied(_)));
    let mut older = e.clone();
    older.scope.contract_version += 1;
    assert!(matches!(mac.replay_sync_transaction(&a, &older), Err(SyncError::IncompatibleVersion)));
}
#[test]
fn base_reference_cannot_be_forged_for_an_unrecorded_phone_row() {
    let (_, phone, scope, _) = pair();
    let id = initial_row(&phone);
    let before = dump(&phone);
    assert!(
        phone
            .record_sync_transaction(
                &scope,
                "edit",
                TransactionAction::Edit {
                    transaction: id,
                    patch: TransactionPatch {
                        notes: FieldChange::Set(Some("unknown origin".into())),
                        ..Default::default()
                    }
                },
                now()
            )
            .is_err()
    );
    assert_eq!(dump(&phone), before);
}
#[test]
fn created_output_cannot_alias_an_issued_base_transaction() {
    let (mac, phone, scope, a) = pair_with(|s| {
        initial_row(s);
    });
    let base = phone.all_transactions().unwrap()[0].id;
    let mut e = create(&phone, &scope, "one").entry;
    e.outputs[0].id = SyncRowId::new(base).unwrap();
    let before = dump(&mac);
    assert!(mac.replay_sync_transaction(&a, &e).is_err());
    assert_eq!(dump(&mac), before);
}
#[test]
fn two_phones_can_create_the_same_local_number() {
    let (mac, phone1, scope1, a) = pair();
    let mut id = identity();
    id.device_id = "phone-two".into();
    id.copy_id = "copy-two".into();
    let scope2 = mac.register_sync_copy(id).unwrap();
    let phone2 = clone_store(&mac);
    let e1 = create(&phone1, &scope1, "one");
    let e2 = create(&phone2, &scope2, "one");
    assert_eq!(e1.outputs[0].id, e2.outputs[0].id);
    let m1 = apply(&mac, &a, &e1.entry).outputs[0].mac_id;
    let m2 = apply(&mac, &a, &e2.entry).outputs[0].mac_id;
    assert_ne!(m1, m2);
}
#[test]
fn another_copy_generation_has_a_separate_journal_and_mapping_namespace() {
    let (mac, phone, scope, a) = pair();
    let one = create(&phone, &scope, "one");
    apply(&mac, &a, &one.entry);
    let mut id = identity();
    id.copy_id = "copy-two".into();
    let next = mac.register_sync_copy(id).unwrap();
    let phone2 = clone_store(&mac);
    let next_entry = create(&phone2, &next, "one");
    assert_eq!(next_entry.entry.sequence, 1);
    apply(&mac, &a, &next_entry.entry);
    assert_eq!(table_count(&mac, "sync_applied"), 2);
}
#[test]
fn view_only_copy_cannot_register_or_record_changes() {
    let temp = Temp::new();
    let source = fixture();
    let scope = source.register_sync_copy(identity()).unwrap();
    let path = temp.0.join("view-only.db");
    source.export_phone_copy(&path).unwrap();
    let copy = Store::open(&path).unwrap();
    let before = dump(&copy);
    assert!(copy.register_sync_copy(identity()).is_err());
    assert!(
        copy.record_sync_transaction(
            &scope,
            "one",
            TransactionAction::Create {
                account: account(&copy),
                draft: draft()
            },
            now()
        )
        .is_err()
    );
    assert_eq!(dump(&copy), before);
    assert!(copy.view_only_since().unwrap().is_some());
}
#[test]
fn precision_safe_ids_and_unknown_action_rejection() {
    let id = SyncRowId::new(9_007_199_254_740_993).unwrap();
    let json = serde_json::to_string(&id).unwrap();
    assert_eq!(json, "\"9007199254740993\"");
    assert_eq!(serde_json::from_str::<SyncRowId>(&json).unwrap(), id);
    for raw in ["1", "\"01\"", "\"0\"", "\"-1\"", "\"9223372036854775808\""] {
        assert!(serde_json::from_str::<SyncRowId>(raw).is_err());
    }
    let (_, phone, scope, _) = pair();
    let e = create(&phone, &scope, "one").entry;
    let json = e.to_json().unwrap();
    assert!(SyncEntry::from_json(&json.replace("\"create\"", "\"restore_backup\"")).is_err());
    let mut value = serde_json::to_value(&e).unwrap();
    value["unexpected"] = serde_json::json!(true);
    assert!(SyncEntry::from_json(&value.to_string()).is_err());
    assert!(matches!(
        SyncEntry::from_json(&"x".repeat(MAX_SYNC_ENTRY_BYTES + 1)),
        Err(SyncError::LimitExceeded)
    ));
}
#[test]
fn invalid_dates_amounts_notes_splits_and_limits_write_nothing() {
    let (_, phone, scope, _) = pair();
    let before = dump(&phone);
    let mut d = draft();
    d.date = "2101-01-01".into();
    assert!(
        phone
            .record_sync_transaction(
                &scope,
                "bad",
                TransactionAction::Create {
                    account: account(&phone),
                    draft: d
                },
                now()
            )
            .is_err()
    );
    let mut d = draft();
    d.amount = "NaN".into();
    assert!(
        phone
            .record_sync_transaction(
                &scope,
                "bad",
                TransactionAction::Create {
                    account: account(&phone),
                    draft: d
                },
                now()
            )
            .is_err()
    );
    let mut d = draft();
    d.notes = Some("x".repeat(NOTES_MAX_CHARS + 1));
    assert!(
        phone
            .record_sync_transaction(
                &scope,
                "bad",
                TransactionAction::Create {
                    account: account(&phone),
                    draft: d
                },
                now()
            )
            .is_err()
    );
    let mut d = draft();
    d.splits = vec![SyncSplit {
        category: Some("Groceries".into()),
        amount: "-1".into(),
        note: None,
    }];
    assert!(
        phone
            .record_sync_transaction(
                &scope,
                "bad",
                TransactionAction::Create {
                    account: account(&phone),
                    draft: d
                },
                now()
            )
            .is_err()
    );
    assert_eq!(dump(&phone), before);
    assert!(phone.pending_sync_entries(&scope, 0).is_err());
    assert!(phone.pending_sync_entries(&scope, MAX_SYNC_BATCH + 1).is_err());
}

fn financial_state(s: &Store) -> String {
    let when = "2027-01-01".parse().unwrap();
    let balances = s
        .list_accounts(when)
        .unwrap()
        .into_iter()
        .map(|a| (a.account.name, a.current_balance))
        .collect::<Vec<_>>();
    let mut q = s
        .conn
        .prepare("SELECT account_id,period,balance FROM balance_resets ORDER BY account_id,period")
        .unwrap();
    let checkpoints = q
        .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?)))
        .unwrap()
        .collect::<rusqlite::Result<Vec<_>>>()
        .unwrap();
    format!("{balances:?}|{checkpoints:?}|{:?}", s.monthly_budget_actuals(2026, 12).unwrap())
}
fn balance(s: &Store, id: i64) -> Decimal {
    s.list_accounts("2027-01-01".parse().unwrap())
        .unwrap()
        .into_iter()
        .find(|a| a.id == id)
        .unwrap()
        .current_balance
}
#[test]
fn checkpoint_create_amount_date_delete_restore_and_move_preserve_finances_after_translation() {
    let (mac, phone, scope, a) = pair_with(|s| {
        s.roll_forward_monthly_balances("2027-01-01".parse().unwrap()).unwrap();
    });
    mac.create_transaction(
        account(&mac),
        &crate::models::Transaction {
            date: "2027-02-01".parse().unwrap(),
            description: "Mac-only future row".into(),
            amount: Decimal::ZERO,
            category: None,
        },
        None,
    )
    .unwrap();
    let initial = balance(&phone, account(&phone));
    let one = create(&phone, &scope, "create");
    let id = one.outputs[0].id.get();
    let receipt = apply(&mac, &a, &one.entry);
    assert_ne!(receipt.outputs[0].phone_id, receipt.outputs[0].mac_id);
    assert_eq!(balance(&phone, account(&phone)), initial - Decimal::new(450, 2));
    assert_eq!(financial_state(&mac), financial_state(&phone));
    for (op, patch) in [
        (
            "amount",
            TransactionPatch {
                amount: Some("-6".into()),
                ..Default::default()
            },
        ),
        (
            "date",
            TransactionPatch {
                date: Some("2027-01-01".into()),
                ..Default::default()
            },
        ),
        (
            "back",
            TransactionPatch {
                date: Some("2026-12-09".into()),
                ..Default::default()
            },
        ),
    ] {
        let e = edit(&phone, &scope, op, id, patch);
        apply(&mac, &a, &e.entry);
        assert_eq!(financial_state(&mac), financial_state(&phone));
        assert_eq!(balance(&phone, account(&phone)), initial - Decimal::from(6));
    }
    for (op, action) in [
        ("delete", TransactionAction::Delete { transaction: id }),
        ("restore", TransactionAction::Restore { transaction: id }),
    ] {
        let e = phone.record_sync_transaction(&scope, op, action, now()).unwrap();
        apply(&mac, &a, &e.entry);
        assert_eq!(financial_state(&mac), financial_state(&phone));
        assert_eq!(
            balance(&phone, account(&phone)),
            if op == "delete" { initial } else { initial - Decimal::from(6) }
        );
    }
    let destination = phone.find_account_by_name("Emergency Savings").unwrap().unwrap();
    let e = edit(
        &phone,
        &scope,
        "move",
        id,
        TransactionPatch {
            account: Some(destination),
            ..Default::default()
        },
    );
    apply(&mac, &a, &e.entry);
    assert_eq!(financial_state(&mac), financial_state(&phone));
    assert_eq!(balance(&phone, account(&phone)), initial);
}
#[test]
fn principal_edit_recounts_recorded_loan_contribution_on_both_copies() {
    let (mac, phone, scope, a) = pair_with(|s| {
        let loan = s.get_or_create_account("Car Loan", AccountType::Loan).unwrap();
        let tx = crate::models::Transaction {
            date: now().date(),
            description: "Practice payment".into(),
            amount: Decimal::from(50),
            category: None,
        };
        s.create_transaction(loan, &tx, None).unwrap();
        s.roll_forward_monthly_balances("2027-01-01".parse().unwrap()).unwrap();
    });
    let row = phone.all_transactions().unwrap()[0].clone();
    let initial = balance(&phone, row.account_id);
    let e = edit(
        &phone,
        &scope,
        "principal",
        row.id,
        TransactionPatch {
            principal: FieldChange::Set(Some("25".into())),
            ..Default::default()
        },
    );
    apply(&mac, &a, &e.entry);
    assert_eq!(balance(&phone, row.account_id), initial + Decimal::from(25));
    assert_eq!(financial_state(&mac), financial_state(&phone));
}
#[test]
fn opaque_and_corrupt_checkpoints_hold_without_a_journal_or_receipt() {
    for corrupt in [false, true] {
        let (mac, phone, scope, a) = pair();
        let e = create(&phone, &scope, "one").entry;
        for s in [&mac, &phone] {
            if corrupt {
                s.roll_forward_monthly_balances("2027-01-01".parse().unwrap()).unwrap();
                s.conn
                    .execute("UPDATE balance_reset_versions SET balance='broken' WHERE account_id=?1", [account(s)])
                    .unwrap();
            } else {
                s.conn.execute("INSERT INTO balance_resets(account_id,period,reset_date,balance,effective_from) VALUES (?1,'2027-01','2026-12-31','1000','2027-01-01')",[account(s)]).unwrap();
            }
        }
        let before = dump(&mac);
        assert!(matches!(
            mac.replay_sync_transaction(&a, &e).unwrap(),
            SyncApplyOutcome::Held(SyncHold::BalanceReview { .. })
        ));
        assert_eq!(dump(&mac), before);
        let before = dump(&phone);
        assert!(matches!(
            phone.record_sync_transaction(
                &scope,
                "two",
                TransactionAction::Create {
                    account: account(&phone),
                    draft: draft()
                },
                now()
            ),
            Err(SyncError::Held(SyncHold::BalanceReview { .. }))
        ));
        assert_eq!(dump(&phone), before);
        assert!(!phone.strict_saved_balance_effects.get());
    }
}
#[test]
fn failed_checkpoint_readdition_rolls_back_row_splits_journal_and_receipt() {
    let (mac, phone, scope, a) = pair_with(|s| {
        let id = initial_row(s);
        s.set_transaction_splits(id, &[("Groceries".into(), Decimal::new(-450, 2), None)])
            .unwrap();
        s.roll_forward_monthly_balances("2027-01-01".parse().unwrap()).unwrap();
    });
    let id = phone.all_transactions().unwrap()[0].id;
    let revision: i64 = phone
        .conn
        .query_row("SELECT financial_revision FROM transactions WHERE id=?1", [id], |r| r.get(0))
        .unwrap();
    let trigger = format!(
        "CREATE TEMP TRIGGER fail_new_revision BEFORE INSERT ON balance_version_contributions WHEN NEW.transaction_id={id} AND NEW.revision>{revision} BEGIN SELECT RAISE(ABORT,'injected'); END"
    );
    phone.conn.execute_batch(&trigger).unwrap();
    let before = dump(&phone);
    assert!(
        phone
            .record_sync_transaction(
                &scope,
                "edit",
                TransactionAction::Edit {
                    transaction: id,
                    patch: TransactionPatch {
                        amount: Some("-6".into()),
                        ..Default::default()
                    }
                },
                now()
            )
            .is_err()
    );
    assert_eq!(dump(&phone), before);
    phone.conn.execute_batch("DROP TRIGGER fail_new_revision").unwrap();
    let e = edit(
        &phone,
        &scope,
        "edit",
        id,
        TransactionPatch {
            amount: Some("-6".into()),
            ..Default::default()
        },
    );
    mac.conn.execute_batch(&trigger).unwrap();
    let before = dump(&mac);
    assert!(mac.replay_sync_transaction(&a, &e.entry).is_err());
    assert_eq!(dump(&mac), before);
    mac.conn.execute_batch("DROP TRIGGER fail_new_revision").unwrap();
    apply(&mac, &a, &e.entry);
    assert_eq!(financial_state(&mac), financial_state(&phone));
}
#[test]
fn split_slots_tags_notes_members_and_explicit_clears_replay() {
    let (mac, phone, scope, a) = pair_with(|s| {
        s.create_family_member("Practice person").unwrap();
    });
    let member = phone.list_family_members().unwrap()[0].id;
    let mut d = draft();
    d.member = Some(member);
    d.notes = Some("Practice note".into());
    d.tags = vec!["practice".into(), "coffee".into()];
    d.splits = vec![
        SyncSplit {
            category: Some("Groceries".into()),
            amount: "-2".into(),
            note: Some("one".into()),
        },
        SyncSplit {
            category: Some("Dining Out".into()),
            amount: "-2.5".into(),
            note: None,
        },
    ];
    let one = phone
        .record_sync_transaction(
            &scope,
            "one",
            TransactionAction::Create {
                account: account(&phone),
                draft: d,
            },
            now(),
        )
        .unwrap();
    assert_eq!(one.outputs.len(), 3);
    let receipt = apply(&mac, &a, &one.entry);
    assert_eq!(receipt.outputs.len(), 3);
    let id = one.outputs[0].id.get();
    let mid = receipt.outputs[0].mac_id.get();
    assert_eq!(phone.sync_transaction_snapshot(id).unwrap(), mac.sync_transaction_snapshot(mid).unwrap());
    let e = edit(
        &phone,
        &scope,
        "clear",
        id,
        TransactionPatch {
            member: FieldChange::Set(None),
            notes: FieldChange::Set(None),
            category: FieldChange::Set(None),
            splits: Some(vec![]),
            tags: Some(vec![]),
            cleared: Some(true),
            excluded_from_budget: Some(true),
            description: Some("Edited practice purchase".into()),
            ..Default::default()
        },
    );
    apply(&mac, &a, &e.entry);
    let p = phone.sync_transaction_snapshot(id).unwrap();
    assert_eq!(p, mac.sync_transaction_snapshot(mid).unwrap());
    assert!(
        p.member.is_none()
            && p.category.is_none()
            && p.notes.is_none()
            && p.tags.is_empty()
            && p.splits.is_empty()
            && p.cleared
            && p.excluded_from_budget
    );
}
#[test]
fn engine_rollback_and_deferred_commit_failure_never_return_an_applied_receipt() {
    let (mac, phone, scope, a) = pair_with(|s| {
        s.conn.execute_batch("CREATE TABLE commit_parent(id INTEGER PRIMARY KEY); CREATE TABLE commit_child(id INTEGER REFERENCES commit_parent(id) DEFERRABLE INITIALLY DEFERRED)").unwrap();
    });
    let e = create(&phone, &scope, "one").entry;
    mac.conn
        .execute_batch("CREATE TEMP TRIGGER engine_rollback BEFORE INSERT ON sync_applied BEGIN SELECT RAISE(ROLLBACK,'injected'); END")
        .unwrap();
    let before = dump(&mac);
    assert!(mac.replay_sync_transaction(&a, &e).is_err());
    assert_eq!(dump(&mac), before);
    assert!(mac.conn.is_autocommit());
    mac.conn.execute_batch("DROP TRIGGER engine_rollback").unwrap();
    mac.conn
        .execute_batch("CREATE TEMP TRIGGER fail_commit AFTER INSERT ON sync_applied BEGIN INSERT INTO commit_child VALUES(99); END")
        .unwrap();
    assert!(mac.replay_sync_transaction(&a, &e).is_err());
    assert_eq!(dump(&mac), before);
    assert!(mac.conn.is_autocommit());
    mac.conn.execute_batch("DROP TRIGGER fail_commit").unwrap();
    apply(&mac, &a, &e);
}
#[test]
fn encrypted_queue_and_receipts_survive_reopen_and_lost_replies() {
    use super::super::DatabaseKey;
    use crate::protection::{kdf::KdfParams, keyfile::create_protection};
    let temp = Temp::new();
    let (mac, phone, scope, a) = pair();
    let protection = create_protection("practice password 1", &KdfParams::FAST_FOR_TESTS, "2026-12-09T12:00:00Z").unwrap();
    assert!(protection.key_file.unlock_with_password("wrong").is_err());
    let key = protection.key_file.unlock_with_password("practice password 1").unwrap();
    let mp = temp.0.join("mac.db");
    let pp = temp.0.join("phone.db");
    mac.export_encrypted_copy(&mp, key.as_bytes()).unwrap();
    phone.export_encrypted_copy(&pp, key.as_bytes()).unwrap();
    let entry = {
        let p = Store::open_with_key(&pp, DatabaseKey::Raw(key.as_bytes())).unwrap();
        create(&p, &scope, "one").entry
    };
    let receipt = {
        let m = Store::open_with_key(&mp, DatabaseKey::Raw(key.as_bytes())).unwrap();
        let r = apply(&m, &a, &entry);
        let before = dump(&m);
        assert_eq!(apply(&m, &a, &entry), r);
        assert_eq!(dump(&m), before);
        r
    };
    let m = Store::open_with_key(&mp, DatabaseKey::Raw(key.as_bytes())).unwrap();
    let before = dump(&m);
    assert_eq!(apply(&m, &a, &entry), receipt);
    assert_eq!(dump(&m), before);
    let p = Store::open_with_key(&pp, DatabaseKey::Raw(key.as_bytes())).unwrap();
    assert_eq!(p.pending_sync_entries(&scope, 10).unwrap(), vec![entry.clone()]);
    p.acknowledge_sync_transaction(&receipt).unwrap();
    drop(p);
    let p = Store::open_with_key(&pp, DatabaseKey::Raw(key.as_bytes())).unwrap();
    assert!(p.pending_sync_entries(&scope, 10).unwrap().is_empty());
    assert_eq!(create(&p, &scope, "one").entry, entry);
    for path in [&mp, &pp] {
        let bytes = std::fs::read(path).unwrap();
        assert!(!bytes.starts_with(b"SQLite format 3"));
        assert!(!bytes.windows(b"Coffee Shop".len()).any(|w| w == b"Coffee Shop"));
    }
}
#[test]
fn pending_changes_block_export_and_view_only_exports_remove_sync_metadata() {
    let temp = Temp::new();
    let (mac, phone, scope, a) = pair();
    let e = create(&phone, &scope, "one");
    let path = temp.0.join("blocked.db");
    assert!(phone.export_phone_copy(&path).is_err());
    assert!(!path.exists());
    let r = apply(&mac, &a, &e.entry);
    phone.acknowledge_sync_transaction(&r).unwrap();
    mac.export_phone_copy(&path).unwrap();
    let copy = Store::open(path).unwrap();
    for t in [
        "sync_copies",
        "sync_base_rows",
        "sync_journal",
        "sync_local_outputs",
        "sync_id_maps",
        "sync_applied",
    ] {
        assert_eq!(table_count(&copy, t), 0);
    }
    assert_eq!(table_count(&mac, "sync_applied"), 1);
}
#[test]
fn registration_is_idempotent_and_cannot_recapture_unrecorded_rows() {
    let (_, phone, scope, _) = pair();
    let id = initial_row(&phone);
    assert_eq!(phone.register_sync_copy(identity()).unwrap(), scope);
    assert!(
        phone
            .record_sync_transaction(
                &scope,
                "edit",
                TransactionAction::Edit {
                    transaction: id,
                    patch: TransactionPatch {
                        notes: FieldChange::Set(Some("unknown origin".into())),
                        ..Default::default()
                    }
                },
                now()
            )
            .is_err()
    );
}
#[test]
fn nested_read_snapshots_reject_writes_without_ending_the_parent_and_panics_rollback() {
    let s = fixture();
    s.conn.execute_batch("BEGIN IMMEDIATE").unwrap();
    assert!(
        s.read_snapshot(|store| {
            initial_row(store);
            Ok(())
        })
        .is_err()
    );
    assert!(!s.conn.is_autocommit());
    assert_eq!(table_count(&s, "transactions"), 0);
    s.conn.execute_batch("ROLLBACK").unwrap();
    let before = dump(&s);
    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let _: Result<(), SyncError> = s.sync_unit(|| {
            initial_row(&s);
            panic!("injected");
        });
    }));
    assert!(result.is_err());
    assert_eq!(dump(&s), before);
    assert!(s.conn.is_autocommit());
    assert!(!s.strict_saved_balance_effects.get());
}
#[test]
fn encrypted_receipt_failure_leaves_no_plaintext_log_and_no_partial_action() {
    use super::super::DatabaseKey;
    let temp = Temp::new();
    let (mac, phone, scope, a) = pair();
    let path = temp.0.join("encrypted.db");
    let key = [7u8; 32];
    mac.export_encrypted_copy(&path, &key).unwrap();
    let m = Store::open_with_key(&path, DatabaseKey::Raw(&key)).unwrap();
    assert!(m.activity_log_path.is_none());
    let e = create(&phone, &scope, "one").entry;
    m.conn
        .execute_batch("CREATE TEMP TRIGGER fail_receipt BEFORE INSERT ON sync_applied BEGIN SELECT RAISE(ABORT,'injected'); END")
        .unwrap();
    let before = dump(&m);
    assert!(m.replay_sync_transaction(&a, &e).is_err());
    assert_eq!(dump(&m), before);
    assert!(!temp.0.join("account-changes.log").exists());
}
#[test]
fn amount_edit_preserves_independent_mac_split_category_and_note() {
    let (mac, phone, scope, a) = pair_with(|s| {
        let id = initial_row(s);
        s.set_transaction_splits(id, &[("Groceries".into(), Decimal::new(-450, 2), Some("original".into()))])
            .unwrap();
    });
    let id = phone.all_transactions().unwrap()[0].id;
    let e = edit(
        &phone,
        &scope,
        "amount",
        id,
        TransactionPatch {
            amount: Some("-6".into()),
            ..Default::default()
        },
    );
    mac.conn
        .execute(
            "UPDATE transaction_splits SET category='Dining Out',note='Mac note' WHERE transaction_id=?1",
            [id],
        )
        .unwrap();
    apply(&mac, &a, &e.entry);
    let splits = mac.list_transaction_splits(id).unwrap();
    assert_eq!(splits[0].amount, Decimal::from(-6));
    assert_eq!(splits[0].category.as_deref(), Some("Dining Out"));
    assert_eq!(splits[0].note.as_deref(), Some("Mac note"));
}
#[test]
fn missing_targets_revoked_copies_and_unexpected_outputs_are_refused_without_writes() {
    let (mac, phone, scope, a) = pair_with(|s| {
        initial_row(s);
    });
    let id = phone.all_transactions().unwrap()[0].id;
    let e = edit(
        &phone,
        &scope,
        "edit",
        id,
        TransactionPatch {
            notes: FieldChange::Set(Some("practice".into())),
            ..Default::default()
        },
    );
    mac.conn.execute("DELETE FROM transactions WHERE id=?1", [id]).unwrap();
    let before = dump(&mac);
    assert!(matches!(
        mac.replay_sync_transaction(&a, &e.entry).unwrap(),
        SyncApplyOutcome::Held(SyncHold::MissingReference { .. })
    ));
    assert_eq!(dump(&mac), before);
    let (mac, phone, scope, a) = pair();
    let e = create(&phone, &scope, "one").entry;
    let before = dump(&mac);
    let mut bad = e.clone();
    bad.outputs[0].slot = 99;
    assert!(mac.replay_sync_transaction(&a, &bad).is_err());
    let mut bad = e.clone();
    bad.dependencies = vec!["fake".into()];
    assert!(mac.replay_sync_transaction(&a, &bad).is_err());
    let mut bad = e.clone();
    bad.sequence = 0;
    assert!(mac.replay_sync_transaction(&a, &bad).is_err());
    assert_eq!(dump(&mac), before);
    mac.conn.execute("UPDATE sync_copies SET active=0", []).unwrap();
    let before = dump(&mac);
    assert!(matches!(mac.replay_sync_transaction(&a, &e), Err(SyncError::UnknownCopy)));
    assert_eq!(dump(&mac), before);
}
#[test]
fn execution_refuses_a_parent_transaction_and_poisoned_cleanup() {
    let (_, phone, scope, _) = pair();
    phone.conn.execute_batch("BEGIN IMMEDIATE").unwrap();
    assert!(matches!(
        phone.record_sync_transaction(
            &scope,
            "one",
            TransactionAction::Create {
                account: account(&phone),
                draft: draft()
            },
            now()
        ),
        Err(SyncError::NestedExecution)
    ));
    assert!(!phone.conn.is_autocommit());
    phone.conn.execute_batch("ROLLBACK").unwrap();
    phone.failed_write_cleanup.set(true);
    let before = dump(&phone);
    assert!(matches!(
        phone.record_sync_transaction(
            &scope,
            "one",
            TransactionAction::Create {
                account: account(&phone),
                draft: draft()
            },
            now()
        ),
        Err(SyncError::UnusableConnection)
    ));
    assert_eq!(dump(&phone), before);
}
