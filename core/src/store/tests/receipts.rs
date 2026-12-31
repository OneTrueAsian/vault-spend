use super::*;
use crate::receipts::{PreparedReceipt, ReceiptError, ReceiptKind};

const CONTENT: &[u8] = b"RECEIPT-CONTENT-MARKER-1234567890";

fn file(bytes: &[u8]) -> PreparedReceipt {
    PreparedReceipt {
        kind: ReceiptKind::Pdf,
        bytes: bytes.to_vec(),
    }
}

fn temp_db(name: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!("vs47-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir.join("vaultspend.db")
}

fn saved(store: &Store, account: i64, description: &str) -> i64 {
    store
        .save_transactions_with_ids(account, &[tx("2026-08-20", description, "-42.17")])
        .unwrap()[0]
}

fn one_row() -> (Store, i64) {
    let store = Store::open_in_memory().unwrap();
    let account = test_account(&store);
    let id = saved(&store, account, "Corner Hardware");
    (store, id)
}

fn attach(store: &Store, transaction: i64) -> i64 {
    store.add_receipt(transaction, "hardware.pdf", &file(CONTENT), test_now()).unwrap().id
}

fn count(store: &Store, table: &str) -> i64 {
    store.conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0)).unwrap()
}

/// Taking a receipt off a transaction has to take its bytes out of the file too, and so out of later
/// backups: SQLite otherwise leaves deleted pages as they were.
#[test]
fn a_removed_receipt_is_not_left_in_the_file_or_a_later_backup() {
    let path = temp_db("wiped");
    let copy = path.with_file_name("later-backup.db");
    let store = Store::open(&path).unwrap();
    let account = test_account(&store);
    let id = saved(&store, account, "Corner Hardware");
    let bytes = b"RECEIPT-CONTENT-MARKER-1234567890".repeat(3000);
    let receipt = store.add_receipt(id, "r.pdf", &file(&bytes), test_now()).unwrap().id;
    store.remove_receipt(receipt).unwrap();
    store.backup_to(&copy).unwrap();
    drop(store);

    for name in [&path, &copy] {
        let held = std::fs::read(name).unwrap();
        assert!(!held.windows(32).any(|w| w == &bytes[..32]), "{} still holds the receipt", name.display());
    }
}

#[test]
fn add_list_read_remove_round_trip() {
    let (store, id) = one_row();
    let added = store.add_receipt(id, "C:\\Users\\me\\hardware.PDF", &file(CONTENT), test_now()).unwrap();
    assert_eq!(
        (added.transaction_id, added.name.as_str(), added.kind.as_str()),
        (id, "hardware.pdf", "pdf")
    );
    assert_eq!(added.byte_size, CONTENT.len() as i64);
    assert_eq!(store.list_receipts(id).unwrap(), vec![added.clone()]);
    assert_eq!(store.transaction_ids_with_receipts().unwrap(), vec![id]);
    assert_eq!(store.receipt_content(added.id).unwrap(), (added.clone(), CONTENT.to_vec()));

    store.remove_receipt(added.id).unwrap();
    assert!(store.list_receipts(id).unwrap().is_empty());
    assert_eq!(count(&store, "receipt_contents"), 0);
    assert_eq!(store.receipt_content(added.id).err(), Some(ReceiptError::NoSuchReceipt));
}

#[test]
fn foreign_keys_are_on() {
    let store = Store::open(temp_db("fk")).unwrap();
    let on: i64 = store.conn.query_row("PRAGMA foreign_keys", [], |r| r.get(0)).unwrap();
    assert_eq!(on, 1);
}

#[test]
fn profile_limit_is_enforced() {
    let (store, id) = one_row();
    let size = CONTENT.len() as u64;
    store.add_receipt_within(2 * size, id, "a.pdf", &file(CONTENT), test_now()).unwrap();
    store.add_receipt_within(2 * size, id, "b.pdf", &file(CONTENT), test_now()).unwrap();
    let third = store.add_receipt_within(2 * size, id, "c.pdf", &file(CONTENT), test_now());
    assert_eq!(third.err(), Some(ReceiptError::ProfileFull));
    assert_eq!(store.list_receipts(id).unwrap().len(), 2);
}

#[test]
fn deleted_missing_or_generated_transaction_is_refused() {
    let (store, id) = one_row();
    store.delete_transaction(id, test_now()).unwrap();
    for gone in [id, 9999] {
        assert_eq!(
            store.add_receipt(gone, "a.pdf", &file(CONTENT), test_now()).err(),
            Some(ReceiptError::NoSuchTransaction)
        );
    }
    let (store, source, generated) = paid_loan();
    assert_eq!(
        store.add_receipt(generated, "a.pdf", &file(CONTENT), test_now()).err(),
        Some(ReceiptError::NotAllowed)
    );
    attach(&store, source);
}

fn paid_loan() -> (Store, i64, i64) {
    let store = Store::open_in_memory().unwrap();
    let account = test_account(&store);
    let loan = store.get_or_create_account("Car Loan", AccountType::Loan).unwrap();
    let source = saved(&store, account, "Loan payment");
    store
        .apply_debt_payment(source, loan, "42.17".parse().unwrap(), "2026-08-20".parse().unwrap())
        .unwrap();
    let generated = store
        .conn
        .query_row("SELECT generated_transaction_id FROM debt_payments", [], |r| r.get(0))
        .unwrap();
    (store, source, generated)
}

#[test]
fn soft_delete_keeps_and_restore_returns() {
    let (store, id) = one_row();
    attach(&store, id);
    store.delete_transaction(id, test_now()).unwrap();
    assert!(store.transaction_ids_with_receipts().unwrap().is_empty());
    store.restore_transactions(&[id]).unwrap();
    assert_eq!(store.transaction_ids_with_receipts().unwrap(), vec![id]);
}

#[test]
fn purge_waits_a_day_and_removes_only_deleted_transactions_receipts() {
    let (store, kept) = one_row();
    let gone = saved(&store, test_account(&store), "Gone");
    attach(&store, kept);
    attach(&store, gone);
    store.delete_transaction(gone, test_now()).unwrap();
    // Undo may still be on screen in another window, so a fresh deletion keeps its receipts.
    let day = chrono::Duration::days(1);
    assert_eq!(store.purge_receipts_of_deleted_transactions(test_now() + day - chrono::Duration::seconds(1)).unwrap(), 0);
    assert_eq!(store.purge_receipts_of_deleted_transactions(test_now() + day).unwrap(), 1);
    assert_eq!((count(&store, "receipts"), count(&store, "receipt_contents")), (1, 1));
    assert_eq!(store.list_receipts(kept).unwrap().len(), 1);
}

#[test]
fn account_delete_removes_receipts() {
    let (store, id) = one_row();
    attach(&store, id);
    store.delete_account(test_account(&store)).unwrap();
    assert_eq!((count(&store, "receipts"), count(&store, "receipt_contents")), (0, 0));
}

#[test]
fn unapply_debt_payment_keeps_source_receipts() {
    let (store, source, _) = paid_loan();
    attach(&store, source);
    store.unapply_debt_payment(source).unwrap();
    assert_eq!(store.list_receipts(source).unwrap().len(), 1);
}

#[test]
fn deleting_the_source_row_removes_receipts() {
    let (store, source, _) = paid_loan();
    attach(&store, source);
    store.hard_delete_transaction_row(source).unwrap();
    assert_eq!((count(&store, "receipts"), count(&store, "receipt_contents")), (0, 0));
}

#[test]
fn split_and_account_move_keep_receipts() {
    let (store, id) = one_row();
    attach(&store, id);
    let part = |category: &str, amount: &str| (category.to_string(), amount.parse().unwrap(), None);
    store
        .set_transaction_splits(id, &[part("Home", "-40.00"), part("Other", "-2.17")])
        .unwrap();
    assert_eq!(store.list_receipts(id).unwrap().len(), 1);

    let savings = store.get_or_create_account("Savings", AccountType::Savings).unwrap();
    let today = "2026-08-21".parse().unwrap();
    let preview = store.preview_account_move(&[id], savings, today).unwrap();
    store.move_transactions_to_account(&[id], savings, &preview.token, today).unwrap();
    assert_eq!(store.list_receipts(id).unwrap().len(), 1);
}

#[test]
fn reopening_and_reimporting_keeps_receipts() {
    let path = temp_db("reopen");
    let id = {
        let store = Store::open(&path).unwrap();
        let account = test_account(&store);
        let id = saved(&store, account, "Corner Hardware");
        attach(&store, id);
        id
    };
    let store = Store::open(&path).unwrap();
    let account = test_account(&store);
    store
        .save_transactions(account, &[tx("2026-08-20", "Corner Hardware", "-42.17")])
        .unwrap();
    store.apply_rule_to_existing("Corner", "Home").unwrap();
    assert_eq!(store.list_receipts(id).unwrap().len(), 1);
}

#[test]
fn damaged_content_is_reported() {
    let (store, id) = one_row();
    let receipt = attach(&store, id);
    store.conn.execute("UPDATE receipt_contents SET content = x'00'", []).unwrap();
    assert_eq!(store.receipt_content(receipt).err(), Some(ReceiptError::Damaged));
}

#[test]
fn activity_log_has_no_file_name() {
    let path = temp_db("log");
    let store = Store::open(&path).unwrap();
    let id = saved(&store, test_account(&store), "Corner Hardware");
    let receipt = store.add_receipt(id, "passport-scan.pdf", &file(CONTENT), test_now()).unwrap().id;
    store.remove_receipt(receipt).unwrap();
    let log = std::fs::read_to_string(path.with_file_name("account-changes.log")).unwrap_or_default();
    assert!(!log.contains("passport-scan"), "{log}");
}

#[test]
fn encrypted_copy_keeps_receipts() {
    let path = temp_db("encrypted");
    let copy = path.with_file_name("protected.db");
    let store = Store::open(&path).unwrap();
    let id = saved(&store, test_account(&store), "Corner Hardware");
    let receipt = attach(&store, id);
    let key = [7u8; 32];
    store.export_encrypted_copy(&copy, &key).unwrap();
    let protected = Store::open_with_key(&copy, DatabaseKey::Raw(&key)).unwrap();
    assert_eq!(protected.receipt_content(receipt).unwrap().1, CONTENT);
    let raw = std::fs::read(&copy).unwrap();
    assert!(
        !raw.windows(CONTENT.len()).any(|w| w == CONTENT),
        "the content is not readable in the file"
    );
}

fn assert_no_receipts(copy: &std::path::Path) {
    let connection = rusqlite::Connection::open(copy).unwrap();
    for table in ["receipts", "receipt_contents"] {
        let rows: i64 = connection.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0)).unwrap();
        assert_eq!(rows, 0, "{table}");
    }
    let raw = std::fs::read(copy).unwrap();
    for secret in [CONTENT, b"hardware.pdf".as_slice()] {
        assert!(!raw.windows(secret.len()).any(|w| w == secret), "left in the file's unused space");
    }
}

fn file_backed_with_receipt(name: &str) -> (Store, std::path::PathBuf, i64) {
    let path = temp_db(name);
    let store = Store::open(&path).unwrap();
    let id = saved(&store, test_account(&store), "Corner Hardware");
    attach(&store, id);
    (store, path, id)
}

#[test]
fn phone_copy_has_no_receipts() {
    let (store, path, id) = file_backed_with_receipt("phone");
    let view_only = path.with_file_name("view.db");
    store.export_phone_copy(&view_only).unwrap();
    assert_no_receipts(&view_only);

    let editable = path.with_file_name("editable.db");
    let identity = crate::store::sync::SyncCopyIdentity {
        profile_id: "practice".into(),
        incarnation: "epoch-one".into(),
        device_id: "phone".into(),
        copy_id: "copy-one".into(),
    };
    store.export_sync_copy(&editable, identity, true).unwrap();
    assert_no_receipts(&editable);
    assert_eq!(store.list_receipts(id).unwrap().len(), 1, "the computer keeps them");
}

#[test]
fn mobile_snapshot_has_no_receipt_fields() {
    let (store, _, _) = file_backed_with_receipt("snapshot");
    let context = crate::store::mobile_snapshot::MobileSnapshotContext {
        installation_id: "installation-test".into(),
        profile_id: "profile-test".into(),
        profile_name: "Practice".into(),
        profile_icon: None,
        epoch: "epoch-test".into(),
        sequence: 1,
        generated_at: chrono::DateTime::parse_from_rfc3339("2026-08-20T12:00:00Z").unwrap().to_utc(),
        alias_key: [7; 32],
    };
    let snapshot = store.build_mobile_snapshot(&context, "2026-08-21".parse().unwrap()).unwrap();
    let text = crate::mobile_snapshot::serialize_mobile_snapshot(&snapshot).unwrap();
    assert!(!text.contains("hardware.pdf") && !text.to_lowercase().contains("receipt"), "{text}");
}

#[test]
fn adding_a_receipt_creates_no_sync_journal_entry() {
    let (store, _, id) = file_backed_with_receipt("journal");
    attach(&store, id);
    assert_eq!(count(&store, "sync_journal"), 0);
}
