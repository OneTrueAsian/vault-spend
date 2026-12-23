//! Changes arriving from a phone: admission, backup, then one entry at a time through the core.
use crate::mobile::{admission::Admission, devices::random};
use budget_core::store::{sync::*, Store};
use serde::{Deserialize, Serialize};
use std::path::Path;

/// The largest upload read. A phone with more sends it in several parts.
pub const MAX_UPLOAD: usize = 4 * 1024 * 1024;

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Upload {
    pub entries: Vec<SyncEntry>,
    /// What the person decided about changes held earlier.
    #[serde(default)]
    pub choices: Vec<SyncChoice>,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Reply {
    pub answers: Vec<SyncBatchItem>,
}
impl Reply {
    /// Every change in the batch is still waiting for a decision.
    pub fn changed_nothing(&self) -> bool {
        !self.answers.iter().any(|a| matches!(a.outcome, SyncItemOutcome::Applied(_)))
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum Refusal {
    Invalid,
    /// Revoked, from another profile or phone, or from before a restore. Needs review.
    NotAdmitted,
    Update,
    Backup,
    Failed,
}
impl Refusal {
    pub fn code(&self) -> &'static str {
        match self {
            Self::Invalid => "sync_invalid",
            Self::NotAdmitted => "sync_not_admitted",
            Self::Update => "sync_update_needed",
            Self::Backup => "sync_backup_failed",
            Self::Failed => "sync_failed",
        }
    }
}

/// Who is sending, as established by the computer.
pub struct Sender<'a> {
    pub profile_id: &'a str,
    pub db_path: &'a Path,
    pub device_id: &'a str,
}

/// Applies a phone's changes in order and stops at the first one held. `backup` must make and check a
/// backup; it runs only when something is about to change.
pub fn apply(
    store: &Store,
    admission: &Admission,
    sender: &Sender<'_>,
    entries: &[SyncEntry],
    choices: &[SyncChoice],
    backup: impl FnOnce() -> Result<(), String>,
) -> Result<Reply, Refusal> {
    let scope = &entries.first().ok_or(Refusal::Invalid)?.scope;
    if entries.len() > MAX_SYNC_BATCH || entries.iter().any(|e| &e.scope != scope) {
        return Err(Refusal::Invalid);
    }
    let identity = &scope.identity;
    if identity.profile_id != sender.profile_id || identity.device_id != sender.device_id {
        return Err(Refusal::NotAdmitted);
    }
    let admitted = admission
        .applied(
            sender.profile_id,
            sender.db_path,
            sender.device_id,
            &identity.copy_id,
            &identity.incarnation,
        )
        .map_err(|_| Refusal::Failed)?
        .ok_or(Refusal::NotAdmitted)?;
    // A database that is behind what was already applied has been put back, with its receipts.
    if store.sync_applied_through(scope).map_err(refusal)? < admitted {
        return Err(Refusal::NotAdmitted);
    }
    let authority = SyncAuthority {
        profile_id: identity.profile_id.clone(),
        incarnation: identity.incarnation.clone(),
    };
    let mut backup = Some(backup);
    let mut before_change = || backup.take().map_or(Ok(()), |backup| backup());
    let answers = store
        .replay_sync_batch(&authority, entries, choices, &mut before_change)
        .map_err(refusal)?;
    let through = answers
        .iter()
        .filter(|a| matches!(a.outcome, SyncItemOutcome::Applied(_)))
        .map(|a| a.sequence)
        .max();
    if let Some(sequence) = through {
        // Only weakens the put-back check if it fails; the changes themselves are saved.
        if let Err(error) = admission.note_applied(sender.profile_id, sender.device_id, &identity.copy_id, sequence) {
            eprintln!("{error}");
        }
    }
    Ok(Reply { answers })
}

fn refusal(error: SyncError) -> Refusal {
    match error {
        SyncError::UnknownCopy | SyncError::WrongProfile | SyncError::WrongIncarnation => Refusal::NotAdmitted,
        SyncError::IncompatibleVersion => Refusal::Update,
        SyncError::InvalidInput(_) | SyncError::LimitExceeded | SyncError::OperationReuse => Refusal::Invalid,
        SyncError::BackupFailed => Refusal::Backup,
        _ => Refusal::Failed,
    }
}

/// The identity for a new copy that may send changes back. `held` is the copy the phone has now,
/// which stays usable until the new one is there. Call under profile exclusion, then export it.
pub fn issue(store: &Store, admission: &Admission, sender: &Sender<'_>, held: Option<&str>) -> Result<SyncCopyIdentity, Refusal> {
    let copy_id = random().map_err(|_| Refusal::Failed)?;
    let incarnation = admission
        .admit(sender.profile_id, sender.db_path, sender.device_id, &copy_id, held)
        .map_err(|_| Refusal::Failed)?;
    let keep: Vec<&str> = [Some(copy_id.as_str()), held].into_iter().flatten().collect();
    store.retire_sync_copies(sender.device_id, &keep).map_err(refusal)?;
    // Every change is answered by now, so guessing and linking can't disagree with one still coming.
    // A failure leaves them for the next copy; it doesn't withhold this one.
    if let Err(error) = store.run_sync_followups() {
        eprintln!("{error}");
    }
    Ok(SyncCopyIdentity {
        profile_id: sender.profile_id.into(),
        incarnation,
        device_id: sender.device_id.into(),
        copy_id,
    })
}

/// This phone copy's next unanswered changes, as many as one upload holds.
#[cfg(any(mobile, test))]
pub fn pending(store: &Store) -> Result<Vec<SyncEntry>, String> {
    let said = |error: SyncError| error.to_string();
    let Some(scope) = store.issued_sync_scope().map_err(said)? else {
        return Ok(Vec::new());
    };
    let mut size = 1024;
    let mut batch = Vec::new();
    for entry in store.pending_sync_entries(&scope, MAX_SYNC_BATCH).map_err(said)? {
        size += entry.to_json().map_err(said)?.len() + 1;
        if size > MAX_UPLOAD {
            break;
        }
        batch.push(entry);
    }
    Ok(batch)
}

/// Records the computer's final answers and returns what is still waiting.
#[cfg(any(mobile, test))]
pub fn acknowledge(store: &Store, reply: &Reply) -> Result<Vec<SyncBatchItem>, String> {
    let mut waiting = Vec::new();
    for answer in &reply.answers {
        match &answer.outcome {
            SyncItemOutcome::Applied(receipt) => store.acknowledge_sync_transaction(receipt).map_err(|e| e.to_string())?,
            _ => waiting.push(answer.clone()),
        }
    }
    Ok(waiting)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use budget_core::{
        models::AccountType,
        store::sync::{TransactionAction, TransactionDraft},
    };
    use std::cell::Cell;
    use std::path::PathBuf;

    pub(crate) struct Pair {
        pub mac: Store,
        pub phone: Store,
        pub admission: Admission,
        pub db: PathBuf,
        pub dir: PathBuf,
    }
    impl Pair {
        pub fn new(name: &str) -> Self {
            Self::build(name, |_| {})
        }
        fn build(name: &str, setup: impl FnOnce(&Store)) -> Self {
            let dir = std::env::temp_dir().join(format!("sync-apply-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            let db = dir.join("vaultspend.db");
            let mac = Store::open(&db).unwrap();
            mac.get_or_create_account("Practice Checking", AccountType::Checking).unwrap();
            setup(&mac);
            let admission = Admission::new(dir.join("sync.json"));
            let incarnation = admission.admit("main", &db, "phone", "copy-1", None).unwrap();
            let identity = SyncCopyIdentity {
                profile_id: "main".into(),
                incarnation,
                device_id: "phone".into(),
                copy_id: "copy-1".into(),
            };
            let copy = dir.join("phone.db");
            mac.export_sync_copy(&copy, identity, true).unwrap();
            let phone = Store::open(&copy).unwrap();
            Self {
                mac,
                phone,
                admission,
                db,
                dir,
            }
        }
        /// A pair whose copy already holds one transaction, returned with its row number.
        pub fn with_row(name: &str) -> (Self, i64) {
            let pair = Self::build(name, |mac| {
                let account = mac.find_account_by_name("Practice Checking").unwrap().unwrap();
                let tx = budget_core::models::Transaction {
                    date: "2026-12-09".parse().unwrap(),
                    description: "Coffee Shop".into(),
                    amount: "-4.50".parse().unwrap(),
                    category: None,
                };
                mac.create_transaction(account, &tx, None).unwrap();
            });
            let id = pair.mac.all_transactions().unwrap()[0].id;
            (pair, id)
        }
        pub fn change_amount(&self, operation: &str, id: i64, amount: &str) {
            let scope = self.phone.issued_sync_scope().unwrap().unwrap();
            let patch = budget_core::store::sync::TransactionPatch {
                amount: Some(amount.into()),
                ..Default::default()
            };
            let action = TransactionAction::Edit { transaction: id, patch };
            let now = "2026-12-09T12:00:00".parse().unwrap();
            self.phone.record_sync_transaction(&scope, operation, action, now).unwrap();
        }
        pub fn add(&self, operation: &str) {
            let scope = self.phone.issued_sync_scope().unwrap().unwrap();
            let account = self.phone.find_account_by_name("Practice Checking").unwrap().unwrap();
            let draft = TransactionDraft::new("2026-12-09", "Coffee Shop", "-4.50");
            let now = "2026-12-09T12:00:00".parse().unwrap();
            self.phone
                .record_sync_transaction(&scope, operation, TransactionAction::Create { account, draft }, now)
                .unwrap();
        }
        pub fn sender(&self) -> Sender<'_> {
            Sender {
                profile_id: "main",
                db_path: &self.db,
                device_id: "phone",
            }
        }
        pub fn count(&self) -> usize {
            self.mac.all_transactions().unwrap().len()
        }
        fn send(&self, entries: &[SyncEntry]) -> Result<Reply, Refusal> {
            apply(&self.mac, &self.admission, &self.sender(), entries, &[], || Ok(()))
        }
    }

    #[test]
    fn changes_are_backed_up_applied_once_and_a_lost_reply_is_answered_again() {
        let pair = Pair::new("once");
        pair.add("add-one");
        pair.add("add-two");
        let entries = pending(&pair.phone).unwrap();
        let backups = Cell::new(0);
        let backup = || {
            assert_eq!(pair.count(), 0, "the backup comes first");
            backups.set(backups.get() + 1);
            Ok(())
        };
        let first = apply(&pair.mac, &pair.admission, &pair.sender(), &entries, &[], backup).unwrap();
        assert_eq!((pair.count(), backups.get()), (2, 1));
        let again = apply(&pair.mac, &pair.admission, &pair.sender(), &entries, &[], || {
            panic!("nothing left to change")
        })
        .unwrap();
        assert_eq!(serde_json::to_string(&first).unwrap(), serde_json::to_string(&again).unwrap());
        assert_eq!(pair.count(), 2);
        assert!(acknowledge(&pair.phone, &again).unwrap().is_empty());
        assert!(pending(&pair.phone).unwrap().is_empty());
    }

    #[test]
    fn a_new_copy_leaves_the_held_one_usable_and_retires_older_ones() {
        let pair = Pair::new("issue");
        pair.add("add-one");
        let entries = pending(&pair.phone).unwrap();
        let issue = |held: Option<&str>| {
            let identity = issue(&pair.mac, &pair.admission, &pair.sender(), held).unwrap();
            let id = identity.copy_id.clone();
            pair.mac.register_sync_copy(identity).unwrap();
            id
        };
        let second = issue(Some("copy-1"));
        assert_eq!(pair.send(&entries).unwrap().answers.len(), 1, "the download may not have arrived");
        issue(Some(&second));
        assert_eq!(pair.send(&entries).unwrap_err(), Refusal::NotAdmitted);
        assert_eq!(pair.count(), 1);
    }

    #[test]
    fn what_the_phone_added_is_categorized_when_its_next_copy_is_made() {
        let pair = Pair::new("followups");
        pair.mac.create_category("Dining Out", None).unwrap();
        pair.mac.upsert_rule("coffee", "Dining Out").unwrap();
        pair.add("add-one");
        pair.send(&pending(&pair.phone).unwrap()).unwrap();
        let category = || pair.mac.all_transactions().unwrap()[0].transaction.category.clone();
        assert_eq!(category(), None);
        issue(&pair.mac, &pair.admission, &pair.sender(), Some("copy-1")).unwrap();
        assert_eq!(category().as_deref(), Some("Dining Out"));
    }

    #[test]
    fn a_failed_backup_applies_nothing() {
        let pair = Pair::new("backup");
        pair.add("add-one");
        let entries = pending(&pair.phone).unwrap();
        let refused = apply(&pair.mac, &pair.admission, &pair.sender(), &entries, &[], || Err("full".into()));
        assert_eq!(refused.unwrap_err(), Refusal::Backup);
        assert_eq!(pair.count(), 0);
    }

    #[test]
    fn another_phone_profile_or_a_restored_database_cannot_apply() {
        let pair = Pair::new("refused");
        pair.add("add-one");
        let entries = pending(&pair.phone).unwrap();
        let try_as = |profile_id: &str, device_id: &str| {
            let sender = Sender {
                profile_id,
                db_path: &pair.db,
                device_id,
            };
            apply(&pair.mac, &pair.admission, &sender, &entries, &[], || panic!("refused before any backup")).unwrap_err()
        };
        assert_eq!(try_as("main", "other-phone"), Refusal::NotAdmitted);
        assert_eq!(try_as("work", "phone"), Refusal::NotAdmitted);
        pair.admission.rotate("main", &pair.db).unwrap();
        assert_eq!(pair.send(&entries).unwrap_err(), Refusal::NotAdmitted);
        assert_eq!(pair.count(), 0);
    }

    /// Changing a password writes the data to a new file under a new key.
    #[test]
    fn changes_made_before_a_password_change_still_apply_once_the_copy_is_carried_over() {
        let pair = Pair::new("password");
        pair.add("add-one");
        let entries = pending(&pair.phone).unwrap();
        let renewed = pair.dir.join("renewed.db");
        pair.mac.export_encrypted_copy(&renewed, &[7; 32]).unwrap();
        let computer = Store::open_with_key(&renewed, budget_core::store::DatabaseKey::Raw(&[7; 32])).unwrap();
        let sender = Sender {
            profile_id: "main",
            db_path: &renewed,
            device_id: "phone",
        };
        let send = || apply(&computer, &pair.admission, &sender, &entries, &[], || Ok(()));
        assert_eq!(send().unwrap_err(), Refusal::NotAdmitted, "a file the computer wasn't told about");

        pair.admission.moved("main", &pair.db, &renewed).unwrap();

        send().unwrap();
        assert_eq!(computer.all_transactions().unwrap().len(), 1);
    }

    #[test]
    fn a_database_rolled_back_in_place_is_not_applied_to_again() {
        let pair = Pair::new("rolled-back");
        let earlier = pair.dir.join("earlier.db");
        pair.mac.backup_to(&earlier).unwrap();
        pair.add("add-one");
        let entries = pending(&pair.phone).unwrap();
        pair.send(&entries).unwrap();
        let restored = Store::open(&earlier).unwrap();
        let refused = apply(&restored, &pair.admission, &pair.sender(), &entries, &[], || {
            panic!("refused before any backup")
        });
        assert_eq!(refused.unwrap_err(), Refusal::NotAdmitted);
    }

    #[test]
    fn a_change_sent_without_the_one_before_it_stays_waiting_on_the_phone() {
        let pair = Pair::new("held");
        pair.add("add-one");
        pair.add("add-two");
        let mut entries = pending(&pair.phone).unwrap();
        entries.remove(0);
        let reply = pair.send(&entries).unwrap();
        let waiting = acknowledge(&pair.phone, &reply).unwrap();
        assert!(
            matches!(&waiting[..], [item] if matches!(&item.outcome, SyncItemOutcome::Held(c) if matches!(c.hold, SyncHold::OutOfOrder { .. }) && !c.can_keep_phone))
        );
        assert_eq!(pending(&pair.phone).unwrap().len(), 2);
        assert_eq!(pair.count(), 0);
    }

    #[test]
    fn a_conflict_comes_back_to_the_phone_and_its_choice_is_carried_out() {
        let (pair, id) = Pair::with_row("conflict");
        pair.change_amount("amount", id, "-6");
        pair.mac.update_transaction_amount(id, "-9".parse().unwrap()).unwrap();
        let entries = pending(&pair.phone).unwrap();
        let amount = || pair.mac.all_transactions().unwrap()[0].transaction.amount.to_string();
        let asked = apply(&pair.mac, &pair.admission, &pair.sender(), &entries, &[], || {
            panic!("nothing to change yet")
        })
        .unwrap();
        // As it crosses the connection.
        let asked: Reply = serde_json::from_slice(&serde_json::to_vec(&asked).unwrap()).unwrap();
        let waiting = acknowledge(&pair.phone, &asked).unwrap();
        let SyncItemOutcome::Held(conflict) = &waiting[0].outcome else {
            panic!("not asked")
        };
        assert_eq!(amount().parse::<f64>().unwrap(), -9.0);
        let choice = SyncChoice {
            operation_id: "amount".into(),
            keep: SyncKeep::Phone,
            seen: vec![conflict.token.clone()],
        };
        let backups = Cell::new(0);
        let reply = apply(&pair.mac, &pair.admission, &pair.sender(), &entries, &[choice], || {
            backups.set(backups.get() + 1);
            Ok(())
        })
        .unwrap();
        assert_eq!(backups.get(), 1);
        assert!(acknowledge(&pair.phone, &reply).unwrap().is_empty());
        assert_eq!(amount().parse::<f64>().unwrap(), -6.0);
        assert!(pending(&pair.phone).unwrap().is_empty());
    }
}
