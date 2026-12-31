//! Matching transactions added by hand with the bank's rows (VS-176).

use super::*;
use crate::store::{
    BankRow, CategorySource, ImportAccount, ImportBatch, ImportBatchError, ImportBatchOutcome, ImportBatchRow, RowCategory, StoredTransaction,
};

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

/// Commits these rows with row `i` matched to the entry `matches[i]` names.
fn commit(store: &Store, rows: Vec<ImportBatchRow>, matches: &[(usize, i64)]) -> Result<ImportBatchOutcome, ImportBatchError> {
    store.commit_import_batch(&ImportBatch {
        rows,
        matches: matches.iter().copied().collect(),
        ..ImportBatch::default()
    })
}

fn only(store: &Store) -> StoredTransaction {
    let mut all = store.all_transactions().unwrap();
    assert_eq!(all.len(), 1, "{all:?}");
    all.remove(0)
}

#[test]
fn a_match_keeps_the_entry_and_takes_the_bank_date_and_description() {
    let store = Store::open_in_memory().unwrap();
    let account = test_account(&store);
    let id = store
        .create_transaction(account, &tx("2026-08-10", "Coffee", "-6.50"), Some("with Sam"))
        .unwrap();
    store.set_category(id, "Treats", CategorySource::User, None).unwrap();
    store.add_tag(id, "work").unwrap();
    store
        .conn
        .execute(
            "INSERT INTO receipts (transaction_id, name, kind, byte_size, sha256, added_at) VALUES (?1, 'slip.png', 'png', 1, 'x', '2026-08-10 09:00:00')",
            [id],
        )
        .unwrap();

    let outcome = commit(&store, vec![row(account, "2026-08-12", "SQ *CAFE 0042", "-6.50")], &[(0, id)]).unwrap();

    assert_eq!((outcome.matched_ids, outcome.inserted_ids), (vec![id], vec![]));
    let kept = only(&store);
    assert_eq!(kept.id, id);
    assert_eq!(
        (kept.transaction.date.to_string().as_str(), kept.transaction.description.as_str()),
        ("2026-08-12", "SQ *CAFE 0042")
    );
    assert_eq!(kept.transaction.category.as_deref(), Some("Treats"));
    assert_eq!((kept.notes.as_deref(), kept.tags.clone()), (Some("with Sam"), vec!["work".to_string()]));
    assert_eq!(store.list_receipts(id).unwrap().len(), 1);
    assert!(!store.is_awaiting_bank(id).unwrap());
}

#[test]
fn the_file_fills_only_blanks_and_adds_tags() {
    let store = Store::open_in_memory().unwrap();
    let account = test_account(&store);
    store.create_category("Treats", None).unwrap();
    store.create_category("Dining", None).unwrap();
    let blank = entry(&store, account, "2026-08-10", "-6.50");
    let filled = entry(&store, account, "2026-08-10", "-9.00");
    store.set_category(filled, "Treats", CategorySource::User, None).unwrap();
    store.update_transaction_notes(filled, Some("mine")).unwrap();

    let with_extras = |description: &str, amount: &str| ImportBatchRow {
        tags: vec!["bank".into()],
        notes: Some("from the file".into()),
        category: RowCategory::Chosen("Dining".into()),
        ..row(account, "2026-08-11", description, amount)
    };
    commit(
        &store,
        vec![with_extras("SQ CAFE", "-6.50"), with_extras("SHOP", "-9.00")],
        &[(0, blank), (1, filled)],
    )
    .unwrap();

    let all = store.all_transactions().unwrap();
    let find = |id: i64| all.iter().find(|t| t.id == id).unwrap();
    assert_eq!(find(blank).transaction.category.as_deref(), Some("Dining"));
    assert_eq!(find(blank).notes.as_deref(), Some("from the file"));
    assert_eq!(find(filled).transaction.category.as_deref(), Some("Treats"));
    assert_eq!(find(filled).notes.as_deref(), Some("mine"));
    assert_eq!(find(filled).tags, vec!["bank".to_string()]);
    let taught: Vec<String> = store.list_rules().unwrap().into_iter().map(|r| r.pattern.to_lowercase()).collect();
    assert_eq!(taught.iter().filter(|p| p.contains("sq cafe")).count(), 1, "{taught:?}");
    assert!(!taught.iter().any(|p| p == "shop"), "{taught:?}");
}

#[test]
fn a_matched_file_is_already_added_next_time() {
    let (store, account, id) = one_entry();
    commit(&store, vec![row(account, "2026-08-12", "SQ CAFE", "-6.50")], &[(0, id)]).unwrap();
    assert_eq!(
        store.check_duplicates(account, &[tx("2026-08-12", "SQ CAFE", "-6.50")]).unwrap(),
        vec![true]
    );
}

#[test]
fn a_match_with_a_pending_row_keeps_waiting() {
    let (store, account, id) = one_entry();
    store
        .commit_import_batch(&ImportBatch {
            rows: vec![row(account, "2026-08-10", "PENDING CAFE", "-6.50")],
            matches: [(0, id)].into(),
            pending: [0].into(),
            ..ImportBatch::default()
        })
        .unwrap();
    assert!(store.is_awaiting_bank(id).unwrap());

    assert_eq!(pairs(&store, account, &[posted("2026-08-12", "-6.50")]), vec![(0, id)]);
    commit(&store, vec![row(account, "2026-08-12", "SQ CAFE", "-6.50")], &[(0, id)]).unwrap();
    assert_eq!(only(&store).transaction.description, "SQ CAFE");
    assert!(!store.is_awaiting_bank(id).unwrap());
}

#[test]
fn a_changed_entry_refuses_the_whole_import() {
    let refused = |name: &str, change: &dyn Fn(&Store, i64), date: &str, amount: &str, other_account: bool, twice: bool| {
        let (store, account, id) = one_entry();
        let other = store.get_or_create_account("Other", AccountType::Checking).unwrap();
        change(&store, id);
        let into = if other_account { other } else { account };
        let mut rows = vec![row(account, "2026-08-11", "NEW ROW", "-1.00"), row(into, date, "SQ CAFE", amount)];
        let mut matches = vec![(1, id)];
        if twice {
            rows.push(row(into, date, "SQ CAFE AGAIN", amount));
            matches.push((2, id));
        }
        let before = store.all_transactions().unwrap();

        let error = commit(&store, rows, &matches).unwrap_err();

        assert!(matches!(error, ImportBatchError::MatchChanged), "{name}: {error}");
        assert_eq!(store.all_transactions().unwrap(), before, "{name}");
    };
    let same: &dyn Fn(&Store, i64) = &|_, _| {};
    refused(
        "deleted",
        &|s, id| s.delete_transaction(id, test_now()).unwrap(),
        "2026-08-11",
        "-6.50",
        false,
        false,
    );
    refused(
        "not waiting",
        &|s, id| s.set_awaiting_bank(id, false).unwrap(),
        "2026-08-11",
        "-6.50",
        false,
        false,
    );
    refused("other account", same, "2026-08-11", "-6.50", true, false);
    refused("other amount", same, "2026-08-11", "-6.60", false, false);
    refused("8 days off", same, "2026-08-18", "-6.50", false, false);
    refused("used twice", same, "2026-08-11", "-6.50", false, true);
    assert_eq!(
        ImportBatchError::MatchChanged.to_string(),
        "A transaction this import was going to match has changed. Review it again before importing. Nothing was imported."
    );
}

#[test]
fn a_match_moves_saved_balances_like_a_date_edit() {
    let balance_after = |change: &dyn Fn(&Store, i64, i64)| {
        let store = Store::open_in_memory().unwrap();
        let card = store.get_or_create_account("Credit Card", AccountType::Credit).unwrap();
        store.set_account_starting_balance(card, "5000.00".parse().unwrap()).unwrap();
        store.save_transactions(card, &[tx("2026-11-20", "Purchase", "-1000.00")]).unwrap();
        store.roll_forward_monthly_balances("2026-12-03".parse().unwrap()).unwrap();
        // Newer than the saved balance; the bank dates it inside.
        let id = store.create_transaction(card, &tx("2026-12-03", "Coffee", "-300.00"), None).unwrap();
        change(&store, card, id);
        store.list_accounts("2026-12-03".parse().unwrap()).unwrap()[0].current_balance
    };
    let edited = balance_after(&|s, _, id| s.update_transaction_date(id, "2026-11-28".parse().unwrap()).unwrap());
    let matched = balance_after(&|s, card, id| {
        commit(s, vec![row(card, "2026-11-28", "SQ CAFE", "-300.00")], &[(0, id)]).unwrap();
    });
    assert_eq!(matched, edited);
    assert_eq!(matched, "3700.00".parse().unwrap());
}

#[test]
fn a_matched_file_is_already_added_however_the_amount_was_typed() {
    for (typed, filed) in [("-6", "-6.00"), ("-6.5", "-6.50"), ("-6.50", "-6.5")] {
        let store = Store::open_in_memory().unwrap();
        let account = test_account(&store);
        let id = entry(&store, account, "2026-08-10", typed);
        commit(&store, vec![row(account, "2026-08-12", "SQ CAFE", filed)], &[(0, id)]).unwrap();
        assert_eq!(
            store.check_duplicates(account, &[tx("2026-08-12", "SQ CAFE", filed)]).unwrap(),
            vec![true],
            "typed {typed}, filed {filed}"
        );
    }
}

#[test]
fn an_entry_the_bank_lists_exactly_stops_waiting() {
    let (store, account, id) = one_entry();
    pairs(&store, account, &[(tx("2026-08-10", "Coffee", "-6.50"), true)]);
    assert!(store.is_awaiting_bank(id).unwrap(), "a pending listing is not the last word");
    pairs(&store, account, &[(tx("2026-08-10", "Coffee", "-6.50"), false)]);
    assert!(!store.is_awaiting_bank(id).unwrap());
    assert!(
        pairs(&store, account, &[posted("2026-08-12", "-6.50")]).is_empty(),
        "a later purchase is a different one"
    );
}
