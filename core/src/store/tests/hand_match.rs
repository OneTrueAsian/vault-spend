//! Matching transactions added by hand with the bank's rows (VS-176).

use super::*;
use crate::store::{ImportAccount, ImportBatch, ImportBatchRow, RowCategory};

fn row(account: i64, date: &str, description: &str, amount: &str) -> ImportBatchRow {
    ImportBatchRow {
        account: ImportAccount::Existing(account),
        transaction: tx(date, description, amount),
        tags: Vec::new(),
        notes: None,
        category: RowCategory::AsFiled,
    }
}

#[test]
fn a_hand_entry_waits_for_the_bank() {
    let store = Store::open_in_memory().unwrap();
    let id = store.create_transaction(test_account(&store), &tx("2026-08-10", "Coffee", "-6.50"), None).unwrap();
    assert!(store.is_awaiting_bank(id).unwrap());
}

#[test]
fn an_imported_row_does_not_wait() {
    let store = Store::open_in_memory().unwrap();
    let account = test_account(&store);
    let ids = store.save_transactions_with_ids(account, &[tx("2026-08-10", "SQ CAFE", "-6.50")]).unwrap();
    assert!(!store.is_awaiting_bank(ids[0]).unwrap());
}

#[test]
fn an_imported_pending_row_waits() {
    let store = Store::open_in_memory().unwrap();
    let account = test_account(&store);
    let batch = ImportBatch {
        rows: vec![row(account, "2026-08-10", "SQ CAFE", "-6.50"), row(account, "2026-08-11", "SHOP", "-3.00")],
        pending: [0].into(),
        ..ImportBatch::default()
    };
    let ids = store.commit_import_batch(&batch).unwrap().inserted_ids;
    assert!(store.is_awaiting_bank(ids[0]).unwrap());
    assert!(!store.is_awaiting_bank(ids[1]).unwrap());
}
