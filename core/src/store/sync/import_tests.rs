//! Stage 6: files brought in on the phone arrive on the computer as the rows the person reviewed.
use super::tests::{account, now, pair_with};
use super::*;
use crate::models::Transaction;
use crate::store::{CategorySource, ImportAccount, ImportBatch, ImportBatchRow, RowCategory};

fn row(account: i64, description: &str, amount: &str, category: RowCategory) -> ImportBatchRow {
    ImportBatchRow {
        account: ImportAccount::Existing(account),
        transaction: Transaction {
            date: now().date(),
            description: description.into(),
            amount: amount.parse().unwrap(),
            category: matches!(category, RowCategory::AsFiled).then(|| "Fun".into()),
        },
        tags: vec![],
        notes: None,
        category,
    }
}
fn seeded() -> (Store, Store, SyncScope, SyncAuthority, i64) {
    let (mac, phone, scope, a) = pair_with(|s| {
        s.create_category("Groceries", None).unwrap();
        s.create_category("Fun", None).unwrap();
    });
    let checking = account(&phone);
    (mac, phone, scope, a, checking)
}
/// Records the import on the phone as the app does, duplicates being what the phone's review flagged.
fn import(phone: &Store, scope: &SyncScope, name: &str, batch: &ImportBatch) -> RecordedSyncChange {
    let plan = phone.import_plan(batch).unwrap();
    phone
        .record_sync_transaction(scope, name, TransactionAction::Plan { plan }, now())
        .unwrap_or_else(|e| panic!("{name}: {e:?}"))
}
fn send(mac: &Store, a: &SyncAuthority, entries: &[SyncEntry], choices: &[SyncChoice]) -> Vec<SyncBatchItem> {
    mac.replay_sync_batch(a, entries, choices, &mut || Ok(())).unwrap()
}
fn applied(item: &SyncBatchItem) -> &SyncReceipt {
    match &item.outcome {
        SyncItemOutcome::Applied(receipt) => receipt,
        other => panic!("{} not applied: {other:?}", item.operation_id),
    }
}
fn held(item: &SyncBatchItem) -> &SyncConflict {
    match &item.outcome {
        SyncItemOutcome::Held(c) => c,
        other => panic!("{} not held: {other:?}", item.operation_id),
    }
}
fn choose(item: &SyncBatchItem, keep: SyncKeep) -> SyncChoice {
    SyncChoice {
        operation_id: item.operation_id.clone(),
        keep,
        seen: vec![held(item).token.clone()],
    }
}
fn data(s: &Store) -> Vec<String> {
    [
        "SELECT id,account_id,date,description,amount,category,category_source,notes FROM transactions ORDER BY id",
        "SELECT * FROM transaction_tags ORDER BY 1,2",
        "SELECT name FROM categories ORDER BY name",
        "SELECT pattern,category FROM rules ORDER BY pattern",
        "SELECT * FROM import_category_mappings ORDER BY 1",
    ]
    .iter()
    .map(|sql| {
        let mut q = s.conn.prepare(sql).unwrap();
        let n = q.column_count();
        let mut rows = q.query([]).unwrap();
        let mut text = format!("{sql}\n");
        while let Some(r) = rows.next().unwrap() {
            for i in 0..n {
                text.push_str(&format!("{:?}|", r.get::<_, rusqlite::types::Value>(i).unwrap()));
            }
            text.push('\n');
        }
        text
    })
    .collect()
}
fn count(s: &Store, description: &str) -> i64 {
    s.conn
        .query_row("SELECT COUNT(*) FROM transactions WHERE description=?1", [description], |r| r.get(0))
        .unwrap()
}

#[test]
fn an_import_replays_with_its_categories_tags_notes_and_remembered_choices() {
    let (mac, phone, scope, a, checking) = seeded();
    let mut first = row(checking, "Corner Cafe", "-4.50", RowCategory::Chosen("Fun".into()));
    first.tags = vec!["trip".into()];
    first.notes = Some("Practice note".into());
    let batch = ImportBatch {
        rows: vec![
            first,
            row(
                checking,
                "Grocer",
                "-20",
                RowCategory::Guess {
                    category: "Groceries".into(),
                    source: CategorySource::Rule,
                    confidence: Some(0.9),
                },
            ),
            row(checking, "Cinema", "-12", RowCategory::AsFiled),
            row(checking, "Unknown", "-1", RowCategory::LeaveUncategorized),
            row(checking, "Pet shop", "-9", RowCategory::Chosen("Pets".into())),
        ],
        create_categories: vec!["Pets".into()],
        remember: vec![("Dining".into(), "Fun".into())],
        sign_preference: Some((checking, true)),
        ..ImportBatch::default()
    };
    let entry = import(&phone, &scope, "import", &batch).entry;

    applied(&send(&mac, &a, &[entry], &[])[0]);

    assert_eq!(data(&mac), data(&phone));
    assert_eq!(count(&mac, "Pet shop"), 1);
}

#[test]
fn rows_the_computer_already_has_are_asked_and_keeping_the_computers_adds_only_the_rest() {
    let (mac, phone, scope, a, checking) = seeded();
    let batch = ImportBatch {
        rows: vec![
            row(checking, "Grocer", "-20", RowCategory::LeaveUncategorized),
            row(checking, "Corner Cafe", "-4.50", RowCategory::LeaveUncategorized),
        ],
        ..ImportBatch::default()
    };
    let recorded = import(&phone, &scope, "import", &batch);
    let phone_grocer = recorded.outputs[0].id.get();
    let theirs = mac.create_transaction(checking, &batch.rows[0].transaction, None).unwrap();

    let items = send(&mac, &a, std::slice::from_ref(&recorded.entry), &[]);
    let conflict = held(&items[0]);
    assert_eq!(conflict.hold, SyncHold::AlreadyThere { count: 1 });
    assert!(conflict.can_keep_phone);
    assert_eq!(count(&mac, "Corner Cafe"), 0, "nothing is added before the person answers");

    let choice = choose(&items[0], SyncKeep::Computer);
    let answer = send(&mac, &a, &[recorded.entry], &[choice]);
    let receipt = applied(&answer[0]);
    assert!(!receipt.discarded);
    assert_eq!(count(&mac, "Grocer"), 1);
    assert_eq!(count(&mac, "Corner Cafe"), 1);
    // A later change to the skipped row on the phone lands on the computer's own row.
    let mapped = receipt.outputs.iter().find(|o| o.phone_id.get() == phone_grocer).unwrap();
    assert_eq!(mapped.mac_id.get(), theirs);
}

#[test]
fn keeping_the_phones_adds_every_row_even_the_ones_already_there() {
    let (mac, phone, scope, a, checking) = seeded();
    let batch = ImportBatch {
        rows: vec![row(checking, "Grocer", "-20", RowCategory::LeaveUncategorized)],
        ..ImportBatch::default()
    };
    let entry = import(&phone, &scope, "import", &batch).entry;
    mac.create_transaction(checking, &batch.rows[0].transaction, None).unwrap();
    let items = send(&mac, &a, std::slice::from_ref(&entry), &[]);

    let choice = choose(&items[0], SyncKeep::Phone);
    applied(&send(&mac, &a, &[entry], &[choice])[0]);

    assert_eq!(count(&mac, "Grocer"), 2);
}

#[test]
fn a_row_the_person_kept_despite_a_duplicate_on_the_phone_is_not_asked_again() {
    let (mac, phone, scope, a, checking) = seeded_with_a_grocer();
    let batch = ImportBatch {
        rows: vec![row(checking, "Grocer", "-20", RowCategory::LeaveUncategorized)],
        ..ImportBatch::default()
    };
    let entry = import(&phone, &scope, "import", &batch).entry;

    applied(&send(&mac, &a, &[entry], &[])[0]);

    assert_eq!(count(&mac, "Grocer"), 2);
}
fn seeded_with_a_grocer() -> (Store, Store, SyncScope, SyncAuthority, i64) {
    let (mac, phone, scope, a) = pair_with(|s| {
        let tx = row(0, "Grocer", "-20", RowCategory::LeaveUncategorized).transaction;
        s.create_transaction(account(s), &tx, None).unwrap();
    });
    let checking = account(&phone);
    (mac, phone, scope, a, checking)
}

#[test]
fn an_import_into_an_account_made_on_the_phone_finds_it_again() {
    let (mac, phone, scope, a, _) = seeded();
    let made = phone
        .record_sync_transaction(
            &scope,
            "account",
            TransactionAction::Plan {
                plan: PlanAction::new(PlanOp::AccountCreate).set("name", "New Card").set("type", "credit"),
            },
            now(),
        )
        .unwrap();
    // An account made on the computer meanwhile takes the number the phone used.
    mac.create_account("Computer Only", crate::models::AccountType::Checking).unwrap();
    let batch = ImportBatch {
        rows: vec![row(made.outputs[0].id.get(), "Grocer", "-20", RowCategory::LeaveUncategorized)],
        ..ImportBatch::default()
    };
    let entry = import(&phone, &scope, "import", &batch).entry;

    for item in send(&mac, &a, &[made.entry, entry], &[]) {
        applied(&item);
    }

    let name: String = mac
        .conn
        .query_row(
            "SELECT a.name FROM transactions t JOIN accounts a ON a.id=t.account_id WHERE t.description='Grocer'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(name, "New Card");
}

#[test]
fn a_year_of_rows_is_one_change_and_a_file_too_big_to_send_is_refused_whole() {
    let (mac, phone, scope, a, checking) = seeded();
    let batch = |n: usize| ImportBatch {
        rows: (0..n)
            .map(|i| row(checking, &format!("Practice shop {i}"), "-1.25", RowCategory::LeaveUncategorized))
            .collect(),
        ..ImportBatch::default()
    };
    let entry = import(&phone, &scope, "year", &batch(2_000)).entry;
    applied(&send(&mac, &a, &[entry], &[])[0]);
    assert_eq!(data(&mac), data(&phone));

    let plan = phone.import_plan(&batch(40_000)).unwrap();
    let refused = phone.record_sync_transaction(&scope, "huge", TransactionAction::Plan { plan }, now());
    assert!(matches!(refused, Err(SyncError::LimitExceeded)), "{refused:?}");
    assert_eq!(count(&phone, "Practice shop 2500"), 0);
}

fn holding(symbol: &str, shares: &str) -> crate::holding_import::HoldingInput {
    crate::holding_import::HoldingInput {
        symbol: symbol.into(),
        name: format!("{symbol} fund"),
        shares: shares.into(),
        price: "10".into(),
        cost_basis: "25".into(),
        asset_class: None,
    }
}
fn broker_pair() -> (Store, Store, SyncScope, SyncAuthority, i64) {
    let (mac, phone, scope, a) = pair_with(|s| {
        s.create_account("Practice Brokerage", crate::models::AccountType::Investment).unwrap();
    });
    let broker = phone.find_account_by_name("Practice Brokerage").unwrap().unwrap();
    (mac, phone, scope, a, broker)
}
fn import_holdings(phone: &Store, scope: &SyncScope, broker: i64, rows: &[crate::holding_import::HoldingInput]) -> RecordedSyncChange {
    let plan = phone.holding_import_plan(broker, rows).unwrap();
    phone
        .record_sync_transaction(scope, "holdings", TransactionAction::Plan { plan }, now())
        .unwrap_or_else(|e| panic!("{e:?}"))
}
fn positions(s: &Store) -> Vec<(String, String)> {
    let mut q = s.conn.prepare("SELECT symbol, shares FROM holdings ORDER BY symbol, id").unwrap();
    q.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
        .unwrap()
        .collect::<rusqlite::Result<_>>()
        .unwrap()
}

#[test]
fn imported_holdings_arrive_on_the_computer() {
    let (mac, phone, scope, a, broker) = broker_pair();
    let entry = import_holdings(&phone, &scope, broker, &[holding("ABC", "3"), holding("XYZ", "1.5")]).entry;

    applied(&send(&mac, &a, &[entry], &[])[0]);

    assert_eq!(positions(&mac), positions(&phone));
    assert_eq!(positions(&mac).len(), 2);
}

#[test]
fn a_symbol_the_computer_already_has_is_asked_and_only_the_rest_can_be_added() {
    let (mac, phone, scope, a, broker) = broker_pair();
    let entry = import_holdings(&phone, &scope, broker, &[holding("ABC", "3"), holding("XYZ", "1")]).entry;
    mac.create_holding(
        broker,
        "ABC",
        "Practice",
        "9".parse().unwrap(),
        "10".parse().unwrap(),
        "1".parse().unwrap(),
        None,
    )
    .unwrap();

    let items = send(&mac, &a, std::slice::from_ref(&entry), &[]);
    let conflict = held(&items[0]);
    assert_eq!(conflict.hold, SyncHold::AlreadyThere { count: 1 });
    assert!(!conflict.can_keep_phone, "an account can't hold one symbol twice");
    assert_eq!(positions(&mac).len(), 1);

    let choice = choose(&items[0], SyncKeep::Computer);
    applied(&send(&mac, &a, &[entry], &[choice])[0]);
    assert_eq!(
        positions(&mac),
        [("ABC".to_string(), "9".to_string()), ("XYZ".to_string(), "1".to_string())]
    );
}

fn setup_file() -> crate::setup_import::SetupImportResult {
    use crate::setup_import::{AccountRow, BucketRow, BudgetRow, CategoryRow, HoldingRow};
    let account = |name: &str, kind: &str| AccountRow {
        name: name.into(),
        account_type: kind.into(),
        starting_balance: Some("100".parse().unwrap()),
        institution: Some("Practice Bank".into()),
        mask: None,
    };
    crate::setup_import::SetupImportResult {
        accounts: vec![account("Travel Pot", "savings"), account("Broker", "investment")],
        categories: vec![CategoryRow { name: "Pets".into() }],
        budgets: vec![BudgetRow {
            category: "Groceries".into(),
            budget_group: "flexible".into(),
            monthly_amount: "350".parse().unwrap(),
            period: None,
        }],
        buckets: vec![BucketRow {
            name: "Holiday".into(),
            target_amount: Some("900".parse().unwrap()),
            target_date: Some("2027-06-01".parse().unwrap()),
            linked_account_name: Some("Travel Pot".into()),
        }],
        holdings: vec![HoldingRow {
            account_name: "Broker".into(),
            symbol: "ABC".into(),
            name: None,
            shares: "2".parse().unwrap(),
            price: "10".parse().unwrap(),
            cost_basis: "15".parse().unwrap(),
            asset_class: None,
        }],
        errors: vec![],
    }
}
fn import_setup(phone: &Store, scope: &SyncScope) -> RecordedSyncChange {
    let (plan, _) = phone.setup_import_plan(&setup_file(), "2026-12").unwrap();
    phone
        .record_sync_transaction(scope, "setup", TransactionAction::Plan { plan }, now())
        .unwrap_or_else(|e| panic!("{e:?}"))
}
fn setup_data(s: &Store) -> Vec<String> {
    [
        "SELECT id,name,account_type,starting_balance,institution FROM accounts ORDER BY id",
        "SELECT name FROM categories ORDER BY name",
        "SELECT category,period,monthly_amount,budget_group FROM budgets ORDER BY category,period",
        "SELECT id,name,target_amount,target_date,account_id FROM buckets ORDER BY id",
        "SELECT id,account_id,symbol,name,shares,price,cost_basis FROM holdings ORDER BY id",
    ]
    .iter()
    .map(|sql| {
        let mut q = s.conn.prepare(sql).unwrap();
        let n = q.column_count();
        let mut rows = q.query([]).unwrap();
        let mut text = format!("{sql}\n");
        while let Some(r) = rows.next().unwrap() {
            for i in 0..n {
                text.push_str(&format!("{:?}|", r.get::<_, rusqlite::types::Value>(i).unwrap()));
            }
            text.push('\n');
        }
        text
    })
    .collect()
}

#[test]
fn a_setup_file_arrives_on_the_computer() {
    let (mac, phone, scope, a) = pair_with(|_| {});
    let recorded = import_setup(&phone, &scope);

    applied(&send(&mac, &a, &[recorded.entry], &[])[0]);

    assert_eq!(setup_data(&mac), setup_data(&phone));
}

#[test]
fn what_a_setup_file_would_repeat_or_overwrite_is_asked_and_only_the_rest_is_added() {
    let (mac, phone, scope, a) = pair_with(|_| {});
    let entry = import_setup(&phone, &scope).entry;
    mac.create_account("Travel Pot", crate::models::AccountType::Checking).unwrap();
    mac.set_budget("Groceries", "2026-12", "500".parse().unwrap(), "flexible").unwrap();

    let items = send(&mac, &a, std::slice::from_ref(&entry), &[]);
    let conflict = held(&items[0]);
    assert_eq!(conflict.hold, SyncHold::AlreadyThere { count: 2 });
    assert!(!conflict.can_keep_phone);

    let choice = choose(&items[0], SyncKeep::Computer);
    applied(&send(&mac, &a, &[entry], &[choice])[0]);
    let amount: String = mac
        .conn
        .query_row(
            "SELECT monthly_amount FROM budgets WHERE category='Groceries' AND period='2026-12'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(amount, "500", "the computer's budget stays");
    assert!(mac.find_account_by_name("Broker").unwrap().is_some());
    assert_eq!(setup_data(&mac)[3].matches("Holiday").count(), 1);
}

fn statement(s: &Store, checking: i64, matched: i64) -> crate::store::StatementFinish {
    let mut layout = crate::statement::layout::built_in_layouts().remove(0);
    layout.recognize = vec!["Practice Bank".into()];
    let _ = s;
    crate::store::StatementFinish {
        account_id: checking,
        period: crate::statement::Period {
            start: "2026-12-01".parse().unwrap(),
            end: "2026-12-09".parse().unwrap(),
        },
        statement_start: Some("0".parse().unwrap()),
        statement_end: Some("-24.50".parse().unwrap()),
        ending_value: None,
        source: crate::store::ReconcileSource::StatementPdf,
        matched: vec![matched],
        add: vec![row(checking, "Grocer", "-20", RowCategory::LeaveUncategorized).transaction],
        add_principal: vec![],
        matched_principal: vec![],
        holdings: vec![],
        statement_shares: None,
        layout: Some((None, "Practice layout".into(), layout)),
    }
}
fn statement_pair() -> (Store, Store, SyncScope, SyncAuthority, i64, i64) {
    let mut coffee = 0;
    let (mac, phone, scope, a) = pair_with(|s| {
        let tx = row(0, "Corner Cafe", "-4.50", RowCategory::LeaveUncategorized).transaction;
        coffee = s.create_transaction(account(s), &tx, None).unwrap();
    });
    let checking = account(&phone);
    (mac, phone, scope, a, checking, coffee)
}
fn record_statement(phone: &Store, scope: &SyncScope, finish: &crate::store::StatementFinish) -> RecordedSyncChange {
    let plan = phone.statement_plan(finish).unwrap();
    phone
        .record_sync_transaction(scope, "statement", TransactionAction::Plan { plan }, now())
        .unwrap_or_else(|e| panic!("{e:?}"))
}
fn reconciled(s: &Store) -> Vec<String> {
    [
        "SELECT account_id,statement_date,statement_balance,period_start,starting_balance,source FROM reconciliations",
        "SELECT id,account_id,description,amount,cleared,reconciliation_id FROM transactions ORDER BY id",
        "SELECT name,layout FROM statement_layouts ORDER BY id",
    ]
    .iter()
    .map(|sql| {
        let mut q = s.conn.prepare(sql).unwrap();
        let n = q.column_count();
        let mut rows = q.query([]).unwrap();
        let mut text = format!("{sql}\n");
        while let Some(r) = rows.next().unwrap() {
            for i in 0..n {
                text.push_str(&format!("{:?}|", r.get::<_, rusqlite::types::Value>(i).unwrap()));
            }
            text.push('\n');
        }
        text
    })
    .collect()
}

#[test]
fn a_statement_finished_on_the_phone_reconciles_the_computer() {
    let (mac, phone, scope, a, checking, coffee) = statement_pair();
    let recorded = record_statement(&phone, &scope, &statement(&phone, checking, coffee));
    assert_eq!(recorded.outputs.len(), 1, "the added row");

    applied(&send(&mac, &a, &[recorded.entry], &[])[0]);

    assert_eq!(reconciled(&mac), reconciled(&phone));
    assert_eq!(mac.list_statement_layouts().unwrap()[0].name, "Practice layout");
}

#[test]
fn a_statement_row_the_computer_already_has_is_asked_and_nothing_is_reconciled() {
    let (mac, phone, scope, a, checking, coffee) = statement_pair();
    let finish = statement(&phone, checking, coffee);
    let entry = record_statement(&phone, &scope, &finish).entry;
    mac.create_transaction(checking, &finish.add[0], None).unwrap();

    let items = send(&mac, &a, std::slice::from_ref(&entry), &[]);
    let conflict = held(&items[0]);
    assert_eq!(conflict.hold, SyncHold::AlreadyThere { count: 1 });
    assert!(!conflict.can_keep_phone);

    let choice = choose(&items[0], SyncKeep::Computer);
    let answer = send(&mac, &a, &[entry], &[choice]);
    assert!(applied(&answer[0]).discarded);
    assert_eq!(count(&mac, "Grocer"), 1);
}
