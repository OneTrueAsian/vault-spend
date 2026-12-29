//! Stage 4: every planning change replays to the same data, and conflicts are held.
use super::tests::{account, dump, initial_row, now, pair_with};
use super::*;
use PlanOp as Op;
use PlanRole as Role;

fn money(value: &str) -> rust_decimal::Decimal {
    value.parse().unwrap()
}
fn day(value: &str) -> chrono::NaiveDate {
    value.parse().unwrap()
}
/// The same planning data on both devices.
fn seeded() -> (Store, Store, SyncScope, SyncAuthority, Ids) {
    let mut ids = Ids::default();
    let (mac, phone, scope, a) = pair_with(|s| {
        ids.checking = account(s);
        ids.savings = s.find_account_by_name("Emergency Savings").unwrap().unwrap();
        ids.card = s.create_account("Practice Card", crate::models::AccountType::Credit).unwrap().unwrap();
        ids.member = s.create_family_member("Sam").unwrap();
        s.create_category("Groceries", None).unwrap();
        s.create_category("Fun", None).unwrap();
        ids.goal = s.create_bucket("Holiday", Some(money("500")), None, None, None, None, None).unwrap();
        ids.bill = s
            .create_recurring("Water", None, money("-42"), "monthly", day("2026-12-20"), None)
            .unwrap();
        ids.first = initial_row(s);
        let add = |account: i64, amount: &str| {
            let tx = crate::models::Transaction {
                date: now().date(),
                description: "Transfer".into(),
                amount: money(amount),
                category: None,
            };
            s.create_transaction(account, &tx, None).unwrap()
        };
        ids.out = add(ids.checking, "-100");
        ids.into = add(ids.savings, "100");
    });
    (mac, phone, scope, a, ids)
}
#[derive(Default, Clone, Copy)]
struct Ids {
    checking: i64,
    savings: i64,
    card: i64,
    member: i64,
    goal: i64,
    bill: i64,
    first: i64,
    out: i64,
    into: i64,
}
fn plan(op: Op) -> PlanAction<i64> {
    PlanAction::new(op)
}
fn record(phone: &Store, scope: &SyncScope, name: &str, plan: PlanAction<i64>) -> RecordedSyncChange {
    phone
        .record_sync_transaction(scope, name, TransactionAction::Plan { plan }, now())
        .unwrap_or_else(|e| panic!("{name}: {e:?}"))
}
/// The tables a person's data lives in, without what each device keeps about syncing or upkeep.
fn data(s: &Store) -> Vec<String> {
    [
        "SELECT * FROM accounts ORDER BY id",
        "SELECT * FROM buckets ORDER BY id",
        "SELECT bucket_id,date,amount,note FROM bucket_contributions ORDER BY id",
        "SELECT * FROM budgets ORDER BY category,period",
        "SELECT * FROM month_reviews ORDER BY period",
        "SELECT * FROM categories ORDER BY name",
        "SELECT * FROM recurring ORDER BY id",
        "SELECT * FROM recurring_dismissals ORDER BY merchant",
        "SELECT * FROM recurring_details ORDER BY recurring_id",
        "SELECT * FROM recurring_price_dismissals ORDER BY recurring_id",
        "SELECT id,account_id,date,description,amount,category,deleted_at IS NOT NULL FROM transactions ORDER BY id",
        "SELECT out_transaction_id,in_transaction_id,auto,reviewed FROM transfer_links ORDER BY 1",
        "SELECT * FROM transfer_candidate_dismissals ORDER BY 1,2",
        "SELECT source_transaction_id,debt_account_id,generated_transaction_id,amount,date FROM debt_payments ORDER BY 1",
        "SELECT account_id,reset_date,balance FROM balance_resets ORDER BY account_id,reset_date",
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
fn every_planning_change_replays_to_the_same_data() {
    let (mac, phone, scope, a, i) = seeded();
    let steps: Vec<(&str, PlanAction<i64>)> = vec![
        ("account-create", plan(Op::AccountCreate).set("name", "Car Loan").set("type", "loan")),
        (
            "account-type",
            plan(Op::AccountType).with(Role::Account, i.savings).set("type", "checking"),
        ),
        (
            "account-details",
            plan(Op::AccountDetails)
                .with(Role::Account, i.checking)
                .set("institution", "Practice Bank")
                .set("mask", "1234"),
        ),
        (
            "account-start",
            plan(Op::AccountStartingBalance).with(Role::Account, i.checking).set("balance", "1000"),
        ),
        (
            "account-override",
            plan(Op::AccountBalanceOverride)
                .with(Role::Account, i.savings)
                .set("balance", "250")
                .set("date", "2026-12-09"),
        ),
        (
            "account-icon",
            plan(Op::AccountIcon).with(Role::Account, i.checking).set("icon", "savings"),
        ),
        ("account-rate", plan(Op::AccountRate).with(Role::Account, i.card).set("rate", "19.9")),
        (
            "account-hidden",
            plan(Op::AccountHidden).with(Role::Account, i.savings).set("hidden", true),
        ),
        (
            "account-payoff",
            plan(Op::AccountDebtPayoff).with(Role::Account, i.card).set("excluded", true),
        ),
        (
            "account-member",
            plan(Op::AccountMember).with(Role::Account, i.checking).with(Role::Member, i.member),
        ),
        (
            "goal-create",
            plan(Op::GoalCreate).set("name", "Bike").set("target", "300").set("sinking", "25"),
        ),
        (
            "goal-details",
            plan(Op::GoalDetails)
                .with(Role::Goal, i.goal)
                .with(Role::Account, i.savings)
                .set("target", "900")
                .set("target_date", "2027-06-01"),
        ),
        ("goal-rename", plan(Op::GoalRename).with(Role::Goal, i.goal).set("name", "Big Holiday")),
        ("goal-member", plan(Op::GoalMember).with(Role::Goal, i.goal).with(Role::Member, i.member)),
        ("goal-tracks", plan(Op::GoalTracksAccount).with(Role::Goal, i.goal).set("tracks", true)),
        (
            "goal-add",
            plan(Op::GoalContribution)
                .with(Role::Goal, i.goal)
                .set("date", "2026-12-09")
                .set("amount", "40")
                .set("note", "gift"),
        ),
        (
            "budget-set",
            plan(Op::BudgetSet)
                .set("category", "Fun")
                .set("period", "2026-12")
                .set("amount", "80")
                .set("group", "flexible"),
        ),
        (
            "budget-cap",
            plan(Op::BudgetCap).set("category", "Fun").set("period", "2026-12").set("enabled", true),
        ),
        (
            "budget-rollover",
            plan(Op::BudgetRollover)
                .set("category", "Fun")
                .set("period", "2026-12")
                .set("enabled", true),
        ),
        ("month-reviewed", plan(Op::MonthReviewed).set("year", 2026).set("month", 11)),
        ("category-create", plan(Op::CategoryCreate).set("name", "Pets")),
        ("category-icon", plan(Op::CategoryIcon).set("name", "Pets").set("icon", "paw")),
        ("category-rename", plan(Op::CategoryRename).set("name", "Pets").set("new", "Animals")),
        ("category-delete", plan(Op::CategoryDelete).set("name", "Animals")),
        (
            "bill-create",
            plan(Op::BillCreate)
                .with(Role::Account, i.checking)
                .set("merchant", "Gym")
                .set("amount", "-30")
                .set("cadence", "monthly")
                .set("anchor", "2026-12-15"),
        ),
        (
            "bill-update",
            plan(Op::BillUpdate)
                .with(Role::Bill, i.bill)
                .set("merchant", "Water Co")
                .set("amount", "-45")
                .set("cadence", "monthly")
                .set("anchor", "2026-12-21"),
        ),
        ("bill-member", plan(Op::BillMember).with(Role::Bill, i.bill).with(Role::Member, i.member)),
        ("bill-status", plan(Op::BillStatus).with(Role::Bill, i.bill).set("status", "paused")),
        (
            "bill-details",
            plan(Op::BillDetails)
                .with(Role::Bill, i.bill)
                .set("trial", "2026-12-20")
                .set("notice", "3")
                .set("remind", "2")
                .set("url", "https://example.com/cancel")
                .set("note", "Ask for a refund"),
        ),
        (
            "bill-price",
            plan(Op::BillDismissPrice).with(Role::Bill, i.bill).set("from", "-42").set("to", "-45"),
        ),
        (
            "bill-candidate",
            plan(Op::BillDismissCandidate)
                .set("merchant", "Cafe")
                .set("amount", "-5")
                .set("cadence", "weekly"),
        ),
        (
            "transfer-dismiss",
            plan(Op::TransferDismiss).with(Role::Transaction, i.out).with(Role::Second, i.into),
        ),
        (
            "transfer-restore",
            plan(Op::TransferRestore).with(Role::Transaction, i.out).with(Role::Second, i.into),
        ),
        (
            "transfer-link",
            plan(Op::TransferLink).with(Role::Transaction, i.out).with(Role::Second, i.into),
        ),
        ("transfer-reviewed", plan(Op::TransferReviewed).with(Role::Transaction, i.out)),
        ("transfer-unlink", plan(Op::TransferUnlink).with(Role::Transaction, i.out)),
        (
            "debt-apply",
            plan(Op::DebtApply)
                .with(Role::Transaction, i.first)
                .with(Role::DebtAccount, i.card)
                .set("amount", "4.50")
                .set("date", "2026-12-09"),
        ),
        ("debt-unapply", plan(Op::DebtUnapply).with(Role::Transaction, i.first)),
        ("bill-delete", plan(Op::BillDelete).with(Role::Bill, i.bill)),
        ("goal-delete", plan(Op::GoalDelete).with(Role::Goal, i.goal)),
        ("budget-delete", plan(Op::BudgetDelete).set("category", "Fun").set("period", "2026-12")),
        ("account-delete", plan(Op::AccountDelete).with(Role::Account, i.savings)),
    ];
    let ops: std::collections::BTreeSet<_> = steps.iter().map(|(_, p)| p.op).collect();
    assert_eq!(ops.len(), 42, "every operation is exercised");
    let before = data(&mac);
    let mut entries = Vec::new();
    for (name, step) in steps {
        entries.push(record(&phone, &scope, name, step).entry);
    }
    for entry in &entries {
        let outcome = mac.replay_sync_transaction(&a, entry).unwrap();
        assert!(matches!(outcome, SyncApplyOutcome::Applied(_)), "{}: {outcome:?}", entry.operation_id);
    }
    for (mine, theirs) in data(&phone).iter().zip(data(&mac)) {
        assert_eq!(mine, &theirs);
    }
    assert_ne!(before, data(&mac));
}

fn conflict(mac: &Store, a: &SyncAuthority, entries: &[SyncEntry], choices: &[SyncChoice]) -> Vec<SyncBatchItem> {
    mac.replay_sync_batch(a, entries, choices, &mut || Ok(())).unwrap()
}
fn held(item: &SyncBatchItem) -> &SyncConflict {
    match &item.outcome {
        SyncItemOutcome::Held(c) => c,
        other => panic!("{} not held: {other:?}", item.operation_id),
    }
}
fn keep_phone(item: &SyncBatchItem) -> SyncChoice {
    SyncChoice {
        operation_id: item.operation_id.clone(),
        keep: SyncKeep::Phone,
        seen: vec![held(item).token.clone()],
    }
}

#[test]
fn a_value_changed_on_both_is_asked_and_other_values_are_left_alone() {
    let (mac, phone, scope, a, i) = seeded();
    let entry = record(
        &phone,
        &scope,
        "rate",
        plan(Op::AccountRate).with(Role::Account, i.card).set("rate", "12"),
    )
    .entry;
    mac.set_account_icon(i.card, Some("credit")).unwrap();
    let other = record(
        &phone,
        &scope,
        "hide",
        plan(Op::AccountHidden).with(Role::Account, i.savings).set("hidden", true),
    )
    .entry;
    mac.set_account_interest_rate(i.card, Some(money("22"))).unwrap();
    let asked = conflict(&mac, &a, &[entry.clone(), other], &[]);
    let found = held(&asked[0]);
    assert_eq!(found.title, "Account: Practice Card");
    assert!(
        found
            .rows
            .iter()
            .any(|r| r.label == "Interest rate" && r.phone == "12" && r.computer == "22"),
        "{:?}",
        found.rows
    );
    assert!(matches!(asked[1].outcome, SyncItemOutcome::Applied(_)));
    let done = conflict(&mac, &a, &[entry], &[keep_phone(&asked[0])]);
    assert!(matches!(done[0].outcome, SyncItemOutcome::Applied(_)));
    let rate: String = mac
        .conn
        .query_row("SELECT interest_rate FROM accounts WHERE id=?1", [i.card], |r| r.get(0))
        .unwrap();
    assert_eq!(rate, "12");
}

#[test]
fn a_name_the_computer_already_has_is_never_turned_into_an_update() {
    for (create, taken) in [
        (plan(Op::AccountCreate).set("name", "Holiday Fund").set("type", "savings"), "account"),
        (plan(Op::GoalCreate).set("name", "Holiday Fund"), "goal"),
        (plan(Op::CategoryCreate).set("name", "Holiday Fund"), "category"),
    ] {
        let (mac, phone, scope, a, _) = seeded();
        let entry = record(&phone, &scope, "add", create).entry;
        match taken {
            "account" => {
                mac.create_account("holiday fund", crate::models::AccountType::Checking).unwrap();
            }
            "goal" => {
                mac.create_bucket("holiday fund", None, None, None, None, None, None).unwrap();
            }
            _ => mac.create_category("holiday fund", None).unwrap(),
        }
        let before = data(&mac);
        let asked = conflict(&mac, &a, &[entry], &[]);
        assert!(matches!(held(&asked[0]).hold, SyncHold::NameTaken { .. }), "{taken}");
        assert!(!held(&asked[0]).can_keep_phone);
        assert!(
            held(&asked[0]).rows.iter().any(|r| r.label == "Name" && r.computer == "Already used"),
            "{:?}",
            held(&asked[0]).rows
        );
        assert_eq!(data(&mac), before);
    }
}

#[test]
fn deleting_an_account_that_gained_transactions_on_the_computer_is_asked() {
    let (mac, phone, scope, a, i) = seeded();
    let entry = record(&phone, &scope, "delete", plan(Op::AccountDelete).with(Role::Account, i.savings)).entry;
    let tx = crate::models::Transaction {
        date: now().date(),
        description: "Added on the computer".into(),
        amount: money("5"),
        category: None,
    };
    mac.create_transaction(i.savings, &tx, None).unwrap();
    let before = data(&mac);
    let asked = conflict(&mac, &a, &[entry], &[]);
    assert!(
        held(&asked[0]).rows.iter().any(|r| r.label == "Transactions" && r.computer == "2"),
        "{:?}",
        held(&asked[0]).rows
    );
    assert_eq!(data(&mac), before);
}

#[test]
fn a_change_to_something_gone_from_the_computer_offers_only_its_version() {
    let (mac, phone, scope, a, i) = seeded();
    let entry = record(
        &phone,
        &scope,
        "rename",
        plan(Op::GoalRename).with(Role::Goal, i.goal).set("name", "Trip"),
    )
    .entry;
    mac.delete_bucket(i.goal).unwrap();
    let asked = conflict(&mac, &a, &[entry], &[]);
    assert!(matches!(held(&asked[0]).hold, SyncHold::MissingReference { .. }));
    assert!(!held(&asked[0]).can_keep_phone);
}

#[test]
fn things_made_on_the_phone_are_found_again_and_wait_with_their_maker() {
    let (mac, phone, scope, a, _) = seeded();
    let made = record(
        &phone,
        &scope,
        "make",
        plan(Op::AccountCreate).set("name", "New Pot").set("type", "savings"),
    );
    let id = made.outputs[0].id.get();
    let draft = TransactionDraft::new("2026-12-09", "Opening", "10");
    let spend = phone
        .record_sync_transaction(&scope, "spend", TransactionAction::Create { account: id, draft }, now())
        .unwrap();
    let rate = record(&phone, &scope, "rate", plan(Op::AccountRate).with(Role::Account, id).set("rate", "4"));
    let entries = [made.entry, spend.entry, rate.entry];
    mac.create_account("New Pot", crate::models::AccountType::Checking).unwrap();
    let asked = conflict(&mac, &a, &entries, &[]);
    assert!(matches!(held(&asked[0]).hold, SyncHold::NameTaken { .. }));
    assert_eq!(asked[1].outcome, SyncItemOutcome::Waiting { on: "make".into() });
    assert_eq!(asked[2].outcome, SyncItemOutcome::Waiting { on: "make".into() });
    let before = dump(&mac);
    mac.conn.execute("DELETE FROM accounts WHERE name='New Pot'", []).unwrap();
    assert_ne!(dump(&mac), before);
    let done = conflict(&mac, &a, &entries, &[]);
    assert!(done.iter().all(|item| matches!(item.outcome, SyncItemOutcome::Applied(_))), "{done:?}");
}
