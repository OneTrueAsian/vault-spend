//! Issued sync copies, retirement and retained answers (stage 2).
use super::tests::fixture;
use super::*;

fn now() -> chrono::NaiveDateTime {
    "2026-12-09T12:00:00".parse().unwrap()
}
fn identity(device: &str, copy: &str) -> SyncCopyIdentity {
    SyncCopyIdentity {
        profile_id: "practice".into(),
        incarnation: "epoch-one".into(),
        device_id: device.into(),
        copy_id: copy.into(),
    }
}
fn authority() -> SyncAuthority {
    SyncAuthority {
        profile_id: "practice".into(),
        incarnation: "epoch-one".into(),
    }
}
struct Temp(std::path::PathBuf);
impl Temp {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("sync-copy-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }
}
impl Drop for Temp {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}
fn add(phone: &Store, scope: &SyncScope, op: &str) -> SyncEntry {
    let account = phone.find_account_by_name("Practice Checking").unwrap().unwrap();
    let draft = TransactionDraft::new("2026-12-09", "Coffee Shop", "-4.50");
    phone
        .record_sync_transaction(scope, op, TransactionAction::Create { account, draft }, now())
        .unwrap()
        .entry
}

#[test]
fn an_issued_editable_copy_records_and_the_computer_applies_it() {
    let dir = Temp::new("editable");
    let mac = fixture();
    mac.register_sync_copy(identity("other-phone", "other-copy")).unwrap();
    let path = dir.0.join("copy.db");
    let scope = mac.export_sync_copy(&path, identity("phone", "copy-1"), true).unwrap();
    let phone = Store::open(&path).unwrap();
    assert_eq!(phone.view_only_since().unwrap(), None);
    assert_eq!(phone.issued_sync_scope().unwrap(), Some(scope.clone()), "only its own scope travels");
    let entry = add(&phone, &scope, "add-one");
    let before = mac.all_transactions().unwrap().len();
    assert!(matches!(
        mac.replay_sync_transaction(&authority(), &entry).unwrap(),
        SyncApplyOutcome::Applied(_)
    ));
    assert_eq!(mac.all_transactions().unwrap().len(), before + 1);
}

#[test]
fn a_copy_issued_while_editing_is_off_stays_view_only() {
    let dir = Temp::new("view-only");
    let mac = fixture();
    let path = dir.0.join("copy.db");
    let scope = mac.export_sync_copy(&path, identity("phone", "copy-1"), false).unwrap();
    let phone = Store::open(&path).unwrap();
    assert!(phone.view_only_since().unwrap().is_some());
    assert!(matches!(
        phone.record_sync_transaction(&scope, "x", TransactionAction::Delete { transaction: 1 }, now()),
        Err(SyncError::InvalidInput("view-only copy"))
    ));
}

#[test]
fn retiring_keeps_only_the_named_copies_of_that_phone_and_keeps_answers() {
    let mac = fixture();
    let phone = fixture();
    let old = mac.register_sync_copy(identity("phone", "copy-1")).unwrap();
    phone.register_sync_copy(identity("phone", "copy-1")).unwrap();
    let held = mac.register_sync_copy(identity("phone", "copy-2")).unwrap();
    let other = mac.register_sync_copy(identity("other", "copy-9")).unwrap();
    let entry = add(&phone, &old, "add-one");
    let SyncApplyOutcome::Applied(receipt) = mac.replay_sync_transaction(&authority(), &entry).unwrap() else {
        panic!("not applied")
    };
    mac.retire_sync_copies("phone", &["copy-2"]).unwrap();
    assert!(matches!(mac.sync_applied_through(&old), Err(SyncError::UnknownCopy)));
    assert_eq!(mac.sync_applied_through(&held).unwrap(), 0);
    assert_eq!(mac.sync_applied_through(&other).unwrap(), 0);
    assert_eq!(mac.saved_sync_answer(&entry).unwrap(), Some(receipt));
}

#[test]
fn a_saved_answer_survives_a_schema_change_and_refuses_changed_inputs() {
    let mac = fixture();
    let phone = fixture();
    let scope = mac.register_sync_copy(identity("phone", "copy-1")).unwrap();
    phone.register_sync_copy(identity("phone", "copy-1")).unwrap();
    let entry = add(&phone, &scope, "add-one");
    assert_eq!(mac.saved_sync_answer(&entry).unwrap(), None);
    mac.replay_sync_transaction(&authority(), &entry).unwrap();
    assert_eq!(mac.sync_applied_through(&scope).unwrap(), 1);
    mac.conn.execute_batch("CREATE TABLE added_by_an_update(id INTEGER)").unwrap();
    assert!(mac.saved_sync_answer(&entry).unwrap().is_some());
    let mut changed = entry.clone();
    changed.recorded_at = "2026-12-10T12:00:00".into();
    assert!(matches!(mac.saved_sync_answer(&changed), Err(SyncError::OperationReuse)));
}

#[test]
fn an_editable_copy_takes_recorded_changes_and_refuses_everything_else() {
    let dir = Temp::new("guard");
    let mac = fixture();
    let path = dir.0.join("copy.db");
    let scope = mac.export_sync_copy(&path, identity("phone", "copy-1"), true).unwrap();
    let phone = Store::open(&path).unwrap();
    assert!(phone.records_changes().unwrap());
    assert!(!mac.records_changes().unwrap());
    let refused = phone.create_family_member("Sam").unwrap_err();
    assert!(refused.to_string().contains("readonly"), "{refused}");
    add(&phone, &scope, "add-one");
    assert!(phone.create_family_member("Sam").is_err(), "still guarded after a recorded change");
    assert_eq!(phone.pending_sync_entries(&scope, 10).unwrap().len(), 1);
    assert_eq!(phone.discard_pending_sync_changes().unwrap(), 1);
    assert!(phone.create_family_member("Sam").is_err());
}

#[test]
fn upkeep_runs_on_an_editable_copy_and_is_not_sent() {
    let dir = Temp::new("upkeep");
    let mac = fixture();
    let path = dir.0.join("copy.db");
    let scope = mac.export_sync_copy(&path, identity("phone", "copy-1"), true).unwrap();
    let phone = Store::open(&path).unwrap();
    phone
        .local_upkeep(|| phone.create_family_member("Added by upkeep"))
        .expect("upkeep may write");
    assert!(phone.create_family_member("Sam").is_err(), "guarded again afterwards");
    assert!(phone.pending_sync_entries(&scope, 10).unwrap().is_empty(), "nothing to send");
    let view_only = dir.0.join("view.db");
    mac.export_phone_copy(&view_only).unwrap();
    let view_only = Store::open(&view_only).unwrap();
    assert!(view_only.local_upkeep(|| view_only.create_family_member("Sam")).is_err());
}
