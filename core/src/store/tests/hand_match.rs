//! Matching transactions added by hand with the bank's rows (VS-176).

use super::*;
use crate::store::{BankRow, ImportAccount, ImportBatch, ImportBatchRow, RowCategory};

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
    let id = store
        .create_transaction(test_account(&store), &tx("2026-08-10", "Coffee", "-6.50"), None)
        .unwrap();
    assert!(store.is_awaiting_bank(id).unwrap());
}

#[test]
fn an_imported_row_does_not_wait() {
    let store = Store::open_in_memory().unwrap();
    let account = test_account(&store);
    let ids = store
        .save_transactions_with_ids(account, &[tx("2026-08-10", "SQ CAFE", "-6.50")])
        .unwrap();
    assert!(!store.is_awaiting_bank(ids[0]).unwrap());
}

#[test]
fn an_imported_pending_row_waits() {
    let store = Store::open_in_memory().unwrap();
    let account = test_account(&store);
    let batch = ImportBatch {
        rows: vec![
            row(account, "2026-08-10", "SQ CAFE", "-6.50"),
            row(account, "2026-08-11", "SHOP", "-3.00"),
        ],
        pending: [0].into(),
        ..ImportBatch::default()
    };
    let ids = store.commit_import_batch(&batch).unwrap().inserted_ids;
    assert!(store.is_awaiting_bank(ids[0]).unwrap());
    assert!(!store.is_awaiting_bank(ids[1]).unwrap());
}

fn entry(store: &Store, account: i64, date: &str, amount: &str) -> i64 {
    store.create_transaction(account, &tx(date, "Coffee", amount), None).unwrap()
}

/// Pairs the rows, all into `account`, and returns (row, entry) pairs.
fn pairs(store: &Store, account: i64, rows: &[(Transaction, bool)]) -> Vec<(usize, i64)> {
    let rows: Vec<BankRow> = rows
        .iter()
        .enumerate()
        .map(|(index, (transaction, pending))| BankRow {
            index,
            account_id: account,
            transaction,
            pending: *pending,
        })
        .collect();
    store
        .suggest_hand_matches(&rows)
        .unwrap()
        .iter()
        .map(|m| (m.index, m.transaction_id))
        .collect()
}

fn posted(date: &str, amount: &str) -> (Transaction, bool) {
    (tx(date, "SQ *CAFE 0042", amount), false)
}

fn one_entry() -> (Store, i64, i64) {
    let store = Store::open_in_memory().unwrap();
    let account = test_account(&store);
    let id = entry(&store, account, "2026-08-10", "-6.50");
    (store, account, id)
}

#[test]
fn seven_days_either_way_matches_and_eight_does_not() {
    let (store, account, id) = one_entry();
    for date in ["2026-08-17", "2026-08-03"] {
        assert_eq!(pairs(&store, account, &[posted(date, "-6.50")]), vec![(0, id)], "{date}");
    }
    for date in ["2026-08-18", "2026-08-02"] {
        assert!(pairs(&store, account, &[posted(date, "-6.50")]).is_empty(), "{date}");
    }
}

#[test]
fn amount_sign_and_account_must_agree() {
    let (store, account, id) = one_entry();
    assert!(pairs(&store, account, &[posted("2026-08-11", "6.50")]).is_empty());
    assert!(pairs(&store, account, &[posted("2026-08-11", "-6.51")]).is_empty());
    let other = store.get_or_create_account("Other", AccountType::Checking).unwrap();
    assert!(pairs(&store, other, &[posted("2026-08-11", "-6.50")]).is_empty());
    assert_eq!(pairs(&store, account, &[posted("2026-08-11", "-6.5")]), vec![(0, id)]);
}

#[test]
fn unmarked_and_deleted_entries_are_not_offered() {
    let (store, account, id) = one_entry();
    store.save_transactions(account, &[tx("2026-08-10", "IMPORTED", "-9.00")]).unwrap();
    assert!(pairs(&store, account, &[posted("2026-08-11", "-9.00")]).is_empty());
    store.delete_transaction(id, test_now()).unwrap();
    assert!(pairs(&store, account, &[posted("2026-08-11", "-6.50")]).is_empty());
}

#[test]
fn an_exact_copy_is_not_offered() {
    let (store, account, _) = one_entry();
    assert!(pairs(&store, account, &[(tx("2026-08-10", "coffee", "-6.50"), false)]).is_empty());
    let both = [(tx("2026-08-10", "Coffee", "-6.50"), false), posted("2026-08-11", "-6.50")];
    assert!(pairs(&store, account, &both).is_empty());
}

#[test]
fn closest_date_wins_and_each_entry_is_used_once() {
    let store = Store::open_in_memory().unwrap();
    let account = test_account(&store);
    let early = entry(&store, account, "2026-08-10", "-6.50");
    let late = entry(&store, account, "2026-08-14", "-6.50");
    assert_eq!(
        pairs(&store, account, &[posted("2026-08-15", "-6.50"), posted("2026-08-11", "-6.50")]),
        vec![(0, late), (1, early)]
    );
    // Equally close to both entries: the older entry, and the earlier row.
    assert_eq!(pairs(&store, account, &[posted("2026-08-12", "-6.50")]), vec![(0, early)]);
    let twins = [
        posted("2026-08-12", "-6.50"),
        posted("2026-08-12", "-6.50"),
        posted("2026-08-12", "-6.50"),
    ];
    assert_eq!(pairs(&store, account, &twins), vec![(0, early), (1, late)]);
}

#[test]
fn posted_rows_are_paired_before_pending_ones() {
    let (store, account, id) = one_entry();
    let rows = [(tx("2026-08-10", "PENDING CAFE", "-6.50"), true), posted("2026-08-12", "-6.50")];
    assert_eq!(pairs(&store, account, &rows), vec![(1, id)]);
}

#[test]
fn a_split_entry_counts_as_categorized() {
    let (store, account, id) = one_entry();
    let bank = tx("2026-08-11", "SQ CAFE", "-6.50");
    let rows = [BankRow {
        index: 3,
        account_id: account,
        transaction: &bank,
        pending: false,
    }];
    let found = &store.suggest_hand_matches(&rows).unwrap()[0];
    assert_eq!((found.index, found.description.as_str(), found.categorized), (3, "Coffee", false));
    assert_eq!((found.date.to_string(), found.amount.to_string()), ("2026-08-10".into(), "-6.50".into()));

    let splits = [
        ("Food".into(), "-4.00".parse().unwrap(), None),
        ("Tips".into(), "-2.50".parse().unwrap(), None),
    ];
    store.set_transaction_splits(id, &splits).unwrap();
    assert!(store.suggest_hand_matches(&rows).unwrap()[0].categorized);
}
