//! Stage 3: which changes wait, what is asked, and what the answers do.
use super::tests::{account, create, edit, initial_row, now, pair_with};
use super::*;

fn amount(value: &str) -> TransactionPatch<i64> {
    TransactionPatch {
        amount: Some(value.into()),
        ..Default::default()
    }
}
fn notes(value: &str) -> TransactionPatch<i64> {
    TransactionPatch {
        notes: FieldChange::Set(Some(value.into())),
        ..Default::default()
    }
}
/// Two rows both devices start with.
fn two_rows() -> (Store, Store, SyncScope, SyncAuthority, i64, i64) {
    let (mac, phone, scope, a) = pair_with(|s| {
        initial_row(s);
        initial_row(s);
    });
    let ids: Vec<i64> = phone.all_transactions().unwrap().iter().map(|t| t.id).collect();
    let (first, second) = (ids[0].min(ids[1]), ids[0].max(ids[1]));
    (mac, phone, scope, a, first, second)
}
fn pending(phone: &Store, scope: &SyncScope) -> Vec<SyncEntry> {
    phone.pending_sync_entries(scope, 100).unwrap()
}
fn run(mac: &Store, a: &SyncAuthority, entries: &[SyncEntry], choices: &[SyncChoice]) -> Vec<SyncBatchItem> {
    mac.replay_sync_batch(a, entries, choices, &mut || Ok(())).unwrap()
}
fn held(item: &SyncBatchItem) -> &SyncConflict {
    match &item.outcome {
        SyncItemOutcome::Held(conflict) => conflict,
        other => panic!("not held: {other:?}"),
    }
}
fn receipt(item: &SyncBatchItem) -> &SyncReceipt {
    match &item.outcome {
        SyncItemOutcome::Applied(receipt) => receipt,
        other => panic!("not applied: {other:?}"),
    }
}
fn keep_phone(item: &SyncBatchItem) -> SyncChoice {
    SyncChoice {
        operation_id: item.operation_id.clone(),
        keep: SyncKeep::Phone,
        seen: vec![held(item).token.clone()],
    }
}
fn keep_computer(item: &SyncBatchItem) -> SyncChoice {
    SyncChoice {
        operation_id: item.operation_id.clone(),
        keep: SyncKeep::Computer,
        seen: vec![],
    }
}
fn row(store: &Store, id: i64) -> (String, Option<String>, bool) {
    store
        .conn
        .query_row("SELECT amount,notes,deleted_at IS NOT NULL FROM transactions WHERE id=?1", [id], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        })
        .unwrap()
}
fn amount_of(store: &Store, id: i64) -> rust_decimal::Decimal {
    row(store, id).0.parse().unwrap()
}
fn dec(value: &str) -> rust_decimal::Decimal {
    value.parse().unwrap()
}
/// A change to the first row that conflicts, one that depends on it, and one that doesn't.
fn conflicted() -> (Store, Store, SyncScope, SyncAuthority, i64, i64) {
    let (mac, phone, scope, a, first, second) = two_rows();
    edit(&phone, &scope, "amount", first, amount("-6"));
    edit(&phone, &scope, "note", first, notes("from phone"));
    edit(&phone, &scope, "other", second, notes("unrelated"));
    mac.update_transaction_amount(first, dec("-9")).unwrap();
    (mac, phone, scope, a, first, second)
}

#[test]
fn a_conflict_holds_that_item_and_lets_unrelated_changes_through() {
    let (mac, phone, scope, a, first, second) = conflicted();
    let mut backups = 0;
    let items = mac
        .replay_sync_batch(&a, &pending(&phone, &scope), &[], &mut || {
            assert_eq!(row(&mac, second).1, None, "the backup comes before the first write");
            backups += 1;
            Ok(())
        })
        .unwrap();
    let conflict = held(&items[0]);
    assert!(conflict.can_keep_phone);
    assert_eq!(conflict.title, "Coffee Shop");
    assert!(
        conflict
            .rows
            .iter()
            .any(|r| r.label == "Amount" && r.phone == "-6" && r.computer == "-9" && r.money),
        "{:?}",
        conflict.rows
    );
    assert_eq!(items[1].outcome, SyncItemOutcome::Waiting { on: "amount".into() });
    receipt(&items[2]);
    assert_eq!(amount_of(&mac, first), dec("-9"));
    assert_eq!(row(&mac, first).1, None);
    assert_eq!(row(&mac, second).1.as_deref(), Some("unrelated"));
    assert_eq!(backups, 1);
}

#[test]
fn keeping_the_phones_applies_it_and_frees_what_waited_and_retries_change_nothing() {
    let (mac, phone, scope, a, first, _) = conflicted();
    let entries = pending(&phone, &scope);
    let choice = keep_phone(&run(&mac, &a, &entries, &[])[0]);
    let items = run(&mac, &a, &entries, std::slice::from_ref(&choice));
    for item in &items {
        assert!(!receipt(item).discarded);
        phone.acknowledge_sync_transaction(receipt(item)).unwrap();
    }
    assert_eq!(amount_of(&mac, first), dec("-6"));
    assert_eq!(row(&mac, first).1.as_deref(), Some("from phone"));
    assert!(pending(&phone, &scope).is_empty());
    let before = super::tests::dump(&mac);
    let again = mac
        .replay_sync_batch(&a, &entries, &[choice], &mut || panic!("nothing left to change"))
        .unwrap();
    assert_eq!(again, items);
    assert_eq!(super::tests::dump(&mac), before);
}

#[test]
fn keeping_the_computers_is_final() {
    let (mac, phone, scope, a, first, _) = conflicted();
    let entries = pending(&phone, &scope);
    let choice = keep_computer(&run(&mac, &a, &entries, &[])[0]);
    let items = run(&mac, &a, &entries, &[choice]);
    assert!(receipt(&items[0]).discarded);
    // The note doesn't touch the amount, so it applies once the amount is decided.
    receipt(&items[1]);
    assert_eq!(amount_of(&mac, first), dec("-9"));
    mac.update_transaction_amount(first, dec("-4.50")).unwrap();
    let again = run(&mac, &a, &entries, &[]);
    assert!(receipt(&again[0]).discarded, "a later retry can't apply what was given up");
    assert_eq!(amount_of(&mac, first), dec("-4.50"));
    phone.acknowledge_sync_transaction(receipt(&items[0])).unwrap();
}

#[test]
fn a_choice_made_about_older_values_is_asked_again() {
    let (mac, phone, scope, a, first, _) = conflicted();
    let entries = pending(&phone, &scope);
    let choice = keep_phone(&run(&mac, &a, &entries, &[])[0]);
    mac.update_transaction_amount(first, dec("-11")).unwrap();
    let items = run(&mac, &a, &entries, std::slice::from_ref(&choice));
    assert_ne!(held(&items[0]).token, choice.seen[0]);
    assert_eq!(amount_of(&mac, first), dec("-11"));
}

#[test]
fn delete_against_edit_asks_and_either_side_can_be_kept() {
    // The computer deleted it; keeping the phone's brings it back with the phone's change.
    let (mac, phone, scope, a, first, second) = two_rows();
    edit(&phone, &scope, "amount", first, amount("-6"));
    phone
        .record_sync_transaction(&scope, "delete", TransactionAction::Delete { transaction: second }, now())
        .unwrap();
    mac.delete_transaction(first, now()).unwrap();
    mac.update_transaction_amount(second, dec("-8")).unwrap();
    let entries = pending(&phone, &scope);
    let asked = run(&mac, &a, &entries, &[]);
    assert!(held(&asked[0]).rows.iter().any(|r| r.computer == "Deleted"), "{:?}", held(&asked[0]).rows);
    assert!(held(&asked[1]).rows.iter().any(|r| r.phone == "Deleted"), "{:?}", held(&asked[1]).rows);
    let items = run(&mac, &a, &entries, &[keep_phone(&asked[0]), keep_phone(&asked[1])]);
    items.iter().for_each(|i| {
        receipt(i);
    });
    assert_eq!((amount_of(&mac, first), row(&mac, first).2), (dec("-6"), false));
    assert!(row(&mac, second).2);
}

#[test]
fn both_deleting_asks_and_keeping_the_phones_changes_nothing() {
    let (mac, phone, scope, a, first, _) = two_rows();
    phone
        .record_sync_transaction(&scope, "delete", TransactionAction::Delete { transaction: first }, now())
        .unwrap();
    mac.delete_transaction(first, now()).unwrap();
    let entries = pending(&phone, &scope);
    let asked = run(&mac, &a, &entries, &[]);
    receipt(&run(&mac, &a, &entries, &[keep_phone(&asked[0])])[0]);
    assert!(row(&mac, first).2);
}

/// An older saved month-end figure whose contents are unknown, on the computer only.
fn opaque(mac: &Store) {
    mac.conn
        .execute(
            "INSERT INTO balance_resets(account_id,period,reset_date,balance,effective_from) VALUES (?1,'2027-01','2026-12-31','1000','2027-01-01')",
            [account(mac)],
        )
        .unwrap();
}
fn saved_balance(mac: &Store) -> String {
    mac.conn
        .query_row("SELECT balance FROM balance_resets WHERE account_id=?1", [account(mac)], |r| r.get(0))
        .unwrap()
}

#[test]
fn an_unknown_saved_balance_needs_its_own_yes_and_is_left_as_it_was() {
    let (mac, phone, scope, a) = pair_with(|_| {});
    create(&phone, &scope, "one");
    opaque(&mac);
    let entries = pending(&phone, &scope);
    let asked = run(&mac, &a, &entries, &[]);
    let conflict = held(&asked[0]);
    assert!(matches!(conflict.hold, SyncHold::BalanceReview { .. }));
    assert!(conflict.can_keep_phone);
    assert!(conflict.rows.iter().any(|r| r.label == "Saved balance"), "{:?}", conflict.rows);
    assert!(mac.all_transactions().unwrap().is_empty());
    receipt(&run(&mac, &a, &entries, &[keep_phone(&asked[0])])[0]);
    assert_eq!(mac.all_transactions().unwrap().len(), 1);
    assert_eq!(saved_balance(&mac), "1000");
}

#[test]
fn a_damaged_saved_balance_cannot_be_forced() {
    let (mac, phone, scope, a) = pair_with(|_| {});
    create(&phone, &scope, "one");
    mac.roll_forward_monthly_balances("2027-01-01".parse().unwrap()).unwrap();
    mac.conn
        .execute("UPDATE balance_reset_versions SET balance='broken' WHERE account_id=?1", [account(&mac)])
        .unwrap();
    let entries = pending(&phone, &scope);
    let asked = run(&mac, &a, &entries, &[]);
    assert!(!held(&asked[0]).can_keep_phone);
    let forced = run(&mac, &a, &entries, &[keep_phone(&asked[0])]);
    held(&forced[0]);
    assert!(mac.all_transactions().unwrap().is_empty());
}

#[test]
fn giving_up_a_new_transaction_leaves_later_changes_to_it_nowhere_to_go() {
    let (mac, phone, scope, a) = pair_with(|_| {});
    let made = create(&phone, &scope, "one");
    edit(&phone, &scope, "two", made.outputs[0].id.get(), notes("about the new one"));
    opaque(&mac);
    let entries = pending(&phone, &scope);
    let asked = run(&mac, &a, &entries, &[]);
    assert_eq!(asked[1].outcome, SyncItemOutcome::Waiting { on: "one".into() });
    let items = run(&mac, &a, &entries, &[keep_computer(&asked[0])]);
    assert!(receipt(&items[0]).discarded);
    let orphan = held(&items[1]);
    assert!(matches!(orphan.hold, SyncHold::MissingReference { .. }));
    assert!(!orphan.can_keep_phone);
    assert!(receipt(&run(&mac, &a, &entries, &[keep_computer(&items[1])])[1]).discarded);
}

#[test]
fn values_that_no_longer_add_up_are_held_not_forced() {
    let (mac, phone, scope, a, first, _) = two_rows();
    let split = |value: &str| SyncSplit {
        category: Some("Groceries".into()),
        amount: value.into(),
        note: None,
    };
    edit(
        &phone,
        &scope,
        "split",
        first,
        TransactionPatch {
            splits: Some(vec![split("-2"), split("-2.50")]),
            ..Default::default()
        },
    );
    mac.update_transaction_amount(first, dec("-9")).unwrap();
    let entries = pending(&phone, &scope);
    let asked = run(&mac, &a, &entries, &[]);
    let after = run(&mac, &a, &entries, &[keep_phone(&asked[0])]);
    assert!(matches!(held(&after[0]).hold, SyncHold::NoLongerFits));
    assert!(!held(&after[0]).can_keep_phone);
}

#[test]
fn a_failed_backup_writes_nothing() {
    let (mac, phone, scope, a, _, _) = conflicted();
    let before = super::tests::dump(&mac);
    let refused = mac.replay_sync_batch(&a, &pending(&phone, &scope), &[], &mut || Err("full".into()));
    assert!(matches!(refused, Err(SyncError::BackupFailed)));
    assert_eq!(super::tests::dump(&mac), before);
}

#[test]
fn unsent_changes_can_be_read_and_then_given_up() {
    let (_, phone, scope, _, first, _) = two_rows();
    edit(&phone, &scope, "amount", first, amount("-6"));
    create(&phone, &scope, "new");
    let unsent = phone.describe_pending_sync_changes().unwrap();
    assert_eq!(unsent.len(), 2);
    assert_eq!(unsent[0].title, "Coffee Shop");
    assert!(unsent[0].rows.iter().any(|r| r.label == "Amount" && r.phone == "-6"));
    assert!(unsent[1].rows.iter().any(|r| r.label == "Account" && r.phone == "Practice Checking"));
    assert_eq!(phone.discard_pending_sync_changes().unwrap(), 2);
    assert!(pending(&phone, &scope).is_empty());
    phone.ensure_no_pending_sync_changes().unwrap();
}
