//! Stage 5: household, assets, investments, settings, reconciliation, rules, moves and signs.
use super::tests::{account, dump, now, pair_with};
use super::*;
use crate::models::{AccountType, Transaction};
use crate::store::CategorySource;
use PlanOp as Op;
use PlanRole as Role;

fn money(value: &str) -> rust_decimal::Decimal {
    value.parse().unwrap()
}
fn day(value: &str) -> chrono::NaiveDate {
    value.parse().unwrap()
}
#[derive(Default, Clone, Copy)]
struct Ids {
    checking: i64,
    savings: i64,
    broker: i64,
    member: i64,
    asset: i64,
    holding: i64,
    coffee: i64,
    shop: i64,
    out: i64,
    into: i64,
}
fn add(s: &Store, account: i64, description: &str, amount: &str) -> i64 {
    let tx = Transaction {
        date: now().date(),
        description: description.into(),
        amount: money(amount),
        category: None,
    };
    s.create_transaction(account, &tx, None).unwrap()
}
fn seeded() -> (Store, Store, SyncScope, SyncAuthority, Ids) {
    let mut ids = Ids::default();
    let (mac, phone, scope, a) = pair_with(|s| {
        ids.checking = account(s);
        ids.savings = s.find_account_by_name("Emergency Savings").unwrap().unwrap();
        ids.broker = s.create_account("Practice Brokerage", AccountType::Investment).unwrap().unwrap();
        ids.member = s.create_family_member("Sam").unwrap();
        s.create_category("Groceries", None).unwrap();
        s.create_category("Fun", None).unwrap();
        ids.asset = s.create_asset("Car", "vehicle", money("9000"), day("2026-12-01"), None).unwrap();
        ids.holding = s
            .create_holding(ids.broker, "ABC", "Practice Fund", money("3"), money("10"), money("25"), None)
            .unwrap();
        ids.coffee = add(s, ids.checking, "Corner Cafe", "-4.50");
        ids.shop = add(s, ids.checking, "Grocer", "-20");
        ids.out = add(s, ids.checking, "Transfer", "-100");
        ids.into = add(s, ids.savings, "Transfer", "100");
    });
    (mac, phone, scope, a, ids)
}
fn plan(op: Op) -> PlanAction<i64> {
    PlanAction::new(op)
}
fn record(phone: &Store, scope: &SyncScope, name: &str, plan: PlanAction<i64>) -> RecordedSyncChange {
    phone
        .record_sync_transaction(scope, name, TransactionAction::Plan { plan }, now())
        .unwrap_or_else(|e| panic!("{name}: {e:?}"))
}
fn send(mac: &Store, a: &SyncAuthority, entries: &[SyncEntry], choices: &[SyncChoice]) -> Vec<SyncBatchItem> {
    mac.replay_sync_batch(a, entries, choices, &mut || Ok(())).unwrap()
}
fn all_applied(items: &[SyncBatchItem]) {
    for item in items {
        assert!(matches!(item.outcome, SyncItemOutcome::Applied(_)), "{item:?}");
    }
}
fn held(item: &SyncBatchItem) -> &SyncConflict {
    match &item.outcome {
        SyncItemOutcome::Held(c) => c,
        other => panic!("{} not held: {other:?}", item.operation_id),
    }
}
fn keep(item: &SyncBatchItem, keep: SyncKeep) -> SyncChoice {
    SyncChoice {
        operation_id: item.operation_id.clone(),
        keep,
        seen: vec![held(item).token.clone()],
    }
}
fn data(s: &Store) -> Vec<String> {
    [
        "SELECT * FROM accounts ORDER BY id",
        "SELECT * FROM family_members ORDER BY id",
        "SELECT * FROM assets ORDER BY id",
        "SELECT id,account_id,symbol,name,shares,price,cost_basis,asset_class FROM holdings ORDER BY id",
        "SELECT * FROM investment_plans ORDER BY account_id",
        "SELECT * FROM allocation_targets ORDER BY asset_class",
        "SELECT * FROM app_settings",
        "SELECT account_id,statement_date,statement_balance,period_start,starting_balance,source FROM reconciliations ORDER BY id",
        "SELECT pattern,category FROM rules ORDER BY pattern",
        "SELECT id,account_id,date,description,amount,category,cleared,reconciliation_id IS NOT NULL,deleted_at IS NOT NULL FROM transactions ORDER BY id",
        "SELECT * FROM anomaly_dismissals ORDER BY 1,2",
        "SELECT revision,payload FROM comparison_setup",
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
fn same(mac: &Store, phone: &Store) {
    for (mine, theirs) in data(phone).iter().zip(data(mac)) {
        assert_eq!(mine, &theirs);
    }
}
fn comparison(account: i64) -> PlanAction<i64> {
    let mut setup = crate::comparisons::setup::ComparisonSetup::empty();
    setup.spending.account_ids = vec![account];
    plan(Op::ComparisonSave)
        .with(Role::Account, account)
        .set("ids", format!("account:{account}"))
        .set("payload", serde_json::to_string(&setup).unwrap())
}

#[test]
fn every_new_change_replays_to_the_same_data() {
    let (mac, phone, scope, a, i) = seeded();
    let steps: Vec<(&str, PlanAction<i64>)> = vec![
        ("member-create", plan(Op::MemberCreate).set("name", "Alex")),
        ("member-rename", plan(Op::MemberRename).with(Role::Member, i.member).set("name", "Sammy")),
        (
            "asset-create",
            plan(Op::AssetCreate)
                .set("name", "Bike")
                .set("type", "other")
                .set("value", "300")
                .set("date", "2026-12-09")
                .set("notes", "Practice"),
        ),
        (
            "asset-value",
            plan(Op::AssetValue)
                .with(Role::Asset, i.asset)
                .set("value", "8500")
                .set("date", "2026-12-09"),
        ),
        (
            "asset-member",
            plan(Op::AssetMember).with(Role::Asset, i.asset).with(Role::Member, i.member),
        ),
        (
            "holding-create",
            plan(Op::HoldingCreate)
                .with(Role::Account, i.broker)
                .set("symbol", "XYZ")
                .set("name", "Other Fund")
                .set("shares", "2")
                .set("price", "5")
                .set("cost", "8")
                .set("class", "stock"),
        ),
        ("holding-price", plan(Op::HoldingPrice).with(Role::Holding, i.holding).set("price", "12")),
        (
            "plan",
            plan(Op::InvestmentPlan)
                .with(Role::Account, i.broker)
                .set("monthly", "100")
                .set("return", "6")
                .set("withdraw", "2040-01-01")
                .set("years", "10")
                .set("inflation", "2.5"),
        ),
        ("target", plan(Op::AllocationTarget).set("class", "stock").set("percent", "60")),
        ("setting", plan(Op::Setting).set("name", "rollover").set("enabled", false)),
        (
            "rule-save",
            plan(Op::RuleSave)
                .set("pattern", "grocer")
                .set("category", "Groceries")
                .set("apply", true),
        ),
        (
            "rule-teach",
            plan(Op::RuleTeach)
                .with(Role::Transaction, i.coffee)
                .set("pattern", "Corner Cafe")
                .set("category", "Fun"),
        ),
        ("rule-delete", plan(Op::RuleDelete).set("pattern", "grocer")),
        (
            "signs",
            plan(Op::SignsFlip).with(Role::Transaction, i.shop).with(Role::Transaction, i.coffee),
        ),
        ("anomaly", plan(Op::AnomalyDismiss).with(Role::Transaction, i.shop).set("kind", "large")),
        ("comparison", comparison(i.checking)),
        ("holding-delete", plan(Op::HoldingDelete).with(Role::Holding, i.holding)),
        ("asset-delete", plan(Op::AssetDelete).with(Role::Asset, i.asset)),
        ("member-delete", plan(Op::MemberDelete).with(Role::Member, i.member)),
    ];
    let before = data(&mac);
    let entries: Vec<_> = steps.into_iter().map(|(name, step)| record(&phone, &scope, name, step).entry).collect();
    all_applied(&send(&mac, &a, &entries, &[]));
    same(&mac, &phone);
    assert_ne!(before, data(&mac));
}

#[test]
fn a_household_name_the_computer_already_has_is_asked_about() {
    for create in [true, false] {
        let (mac, phone, scope, a, i) = seeded();
        let change = if create {
            plan(Op::MemberCreate).set("name", "Alex")
        } else {
            plan(Op::MemberRename).with(Role::Member, i.member).set("name", "Alex")
        };
        let entry = record(&phone, &scope, "one", change).entry;
        mac.create_family_member("alex").unwrap();
        let before = data(&mac);
        let asked = send(&mac, &a, &[entry], &[]);
        assert!(matches!(held(&asked[0]).hold, SyncHold::NameTaken { .. }), "{create}");
        assert_eq!(data(&mac), before);
    }
}

#[test]
fn removing_someone_who_gained_things_on_the_computer_is_asked() {
    let (mac, phone, scope, a, i) = seeded();
    let entry = record(&phone, &scope, "remove", plan(Op::MemberDelete).with(Role::Member, i.member)).entry;
    mac.set_asset_member(i.asset, Some(i.member)).unwrap();
    let before = data(&mac);
    let asked = send(&mac, &a, std::slice::from_ref(&entry), &[]);
    assert_eq!(held(&asked[0]).title, "Household member: Sam");
    assert_eq!(data(&mac), before);
    all_applied(&send(&mac, &a, &[entry], &[keep(&asked[0], SyncKeep::Phone)]));
    assert!(mac.list_family_members().unwrap().is_empty());
}

#[test]
fn people_assets_and_holdings_made_on_the_phone_are_found_again() {
    let (mac, phone, scope, a, i) = seeded();
    // The computer takes the next row numbers first, so the phone's must be translated.
    mac.create_family_member("Elsewhere").unwrap();
    mac.create_asset("Boat", "other", money("1"), day("2026-12-09"), None).unwrap();
    mac.create_holding(i.broker, "Q", "Q", money("1"), money("1"), money("1"), None).unwrap();
    let member = record(&phone, &scope, "person", plan(Op::MemberCreate).set("name", "Alex"));
    let asset = record(
        &phone,
        &scope,
        "asset",
        plan(Op::AssetCreate)
            .set("name", "Bike")
            .set("type", "other")
            .set("value", "300")
            .set("date", "2026-12-09"),
    );
    let holding = record(
        &phone,
        &scope,
        "holding",
        plan(Op::HoldingCreate)
            .with(Role::Account, i.broker)
            .set("symbol", "XYZ")
            .set("name", "Other Fund")
            .set("shares", "2")
            .set("price", "5")
            .set("cost", "8"),
    );
    let (member_id, asset_id, holding_id) = (member.outputs[0].id.get(), asset.outputs[0].id.get(), holding.outputs[0].id.get());
    let owner = record(
        &phone,
        &scope,
        "owner",
        plan(Op::AssetMember).with(Role::Asset, asset_id).with(Role::Member, member_id),
    );
    let price = record(
        &phone,
        &scope,
        "price",
        plan(Op::HoldingPrice).with(Role::Holding, holding_id).set("price", "7"),
    );
    let entries = [member.entry, asset.entry, holding.entry, owner.entry, price.entry];
    all_applied(&send(&mac, &a, &entries, &[]));
    let bike = mac.list_assets().unwrap().into_iter().find(|a| a.name == "Bike").unwrap();
    assert_eq!(bike.member_name.as_deref(), Some("Alex"));
    let price: String = mac
        .conn
        .query_row("SELECT price FROM holdings WHERE symbol='XYZ'", [], |r| r.get(0))
        .unwrap();
    assert_eq!(price, "7");
}

#[test]
fn a_setting_or_plan_changed_on_both_is_asked() {
    let (mac, phone, scope, a, i) = seeded();
    let setting = record(&phone, &scope, "setting", plan(Op::Setting).set("name", "rollover").set("enabled", false)).entry;
    let invest = record(
        &phone,
        &scope,
        "plan",
        plan(Op::InvestmentPlan).with(Role::Account, i.broker).set("return", "5"),
    )
    .entry;
    mac.set_rollover_enabled(false).unwrap();
    mac.set_rollover_enabled(true).unwrap();
    mac.set_rollover_enabled(false).unwrap();
    mac.set_investment_plan(
        i.broker,
        &crate::store::InvestmentPlan {
            annual_return_pct: money("9"),
            ..Default::default()
        },
        now().date(),
    )
    .unwrap();
    let asked = send(&mac, &a, &[setting, invest], &[]);
    assert!(matches!(held(&asked[0]).hold, SyncHold::FieldsChanged { .. }));
    assert!(
        held(&asked[1]).rows.iter().any(|r| r.phone == "5" && r.computer == "9"),
        "{:?}",
        held(&asked[1]).rows
    );
}

fn taught(phone: &Store, scope: &SyncScope, id: i64, category: &str) -> [SyncEntry; 2] {
    let patch = TransactionPatch {
        category: FieldChange::Set(Some(category.into())),
        ..Default::default()
    };
    let edit = phone
        .record_sync_transaction(scope, "edit", TransactionAction::Edit { transaction: id, patch }, now())
        .unwrap();
    let teach = record(
        phone,
        scope,
        "teach",
        plan(Op::RuleTeach)
            .with(Role::Transaction, id)
            .set("pattern", "Corner Cafe")
            .set("category", category),
    );
    [edit.entry, teach.entry]
}
fn rule(s: &Store) -> Option<String> {
    s.list_rules()
        .unwrap()
        .into_iter()
        .find(|r| r.pattern == "Corner Cafe")
        .map(|r| r.category)
}

#[test]
fn a_category_chosen_on_the_phone_teaches_the_computer_its_rule() {
    let (mac, phone, scope, a, i) = seeded();
    let entries = taught(&phone, &scope, i.coffee, "Fun");
    all_applied(&send(&mac, &a, &entries, &[]));
    assert_eq!(rule(&mac).as_deref(), Some("Fun"));
}

#[test]
fn a_rule_changed_on_the_computer_is_asked_about_before_the_phone_replaces_it() {
    let (mac, phone, scope, a, i) = seeded();
    let entries = taught(&phone, &scope, i.coffee, "Fun");
    mac.upsert_rule("Corner Cafe", "Groceries").unwrap();
    let asked = send(&mac, &a, &entries, &[]);
    assert!(matches!(asked[0].outcome, SyncItemOutcome::Applied(_)), "{asked:?}");
    assert_eq!(held(&asked[1]).title, "Rule: Corner Cafe");
    assert!(
        held(&asked[1]).rows.iter().any(|r| r.phone == "Fun" && r.computer == "Groceries"),
        "{:?}",
        held(&asked[1]).rows
    );
    assert_eq!(rule(&mac).as_deref(), Some("Groceries"));
    all_applied(&send(&mac, &a, &entries, &[keep(&asked[1], SyncKeep::Phone)]));
    assert_eq!(rule(&mac).as_deref(), Some("Fun"));
}

#[test]
fn a_category_given_up_teaches_nothing() {
    let (mac, phone, scope, a, i) = seeded();
    let entries = taught(&phone, &scope, i.coffee, "Fun");
    mac.set_category(i.coffee, "Groceries", CategorySource::User, None).unwrap();
    let asked = send(&mac, &a, &entries, &[]);
    assert!(matches!(asked[0].outcome, SyncItemOutcome::Held(_)));
    all_applied(&send(&mac, &a, &entries, &[keep(&asked[0], SyncKeep::Computer)]));
    assert_eq!(rule(&mac), None);
}

#[test]
fn the_computer_guesses_and_links_only_after_the_whole_batch() {
    let (mac, phone, scope, a, i) = seeded();
    mac.upsert_rule("bakery", "Groceries").unwrap();
    mac.set_auto_link_transfers(true).unwrap();
    let spend = |name: &str, account: i64, description: &str, amount: &str| {
        let draft = TransactionDraft::new("2026-12-09", description, amount);
        phone
            .record_sync_transaction(&scope, name, TransactionAction::Create { account, draft }, now())
            .unwrap()
    };
    let bread = spend("bread", i.checking, "Bakery", "-6");
    let out = spend("out", i.checking, "To savings", "-55");
    let into = spend("into", i.savings, "From checking", "55");
    all_applied(&send(&mac, &a, &[bread.entry, out.entry, into.entry], &[]));
    let category = |s: &Store, description: &str| -> Option<String> {
        s.conn
            .query_row("SELECT category FROM transactions WHERE description=?1", [description], |r| r.get(0))
            .unwrap()
    };
    let links = |s: &Store| -> i64 { s.conn.query_row("SELECT COUNT(*) FROM transfer_links", [], |r| r.get(0)).unwrap() };
    assert_eq!(category(&mac, "Bakery"), None, "nothing is guessed while changes may still be arriving");
    assert_eq!(links(&mac), 0);
    mac.run_sync_followups().unwrap();
    assert_eq!(category(&mac, "Bakery").as_deref(), Some("Groceries"));
    assert!(links(&mac) >= 1);
    // A category the person then clears stays cleared.
    mac.conn
        .execute("UPDATE transactions SET category=NULL WHERE description='Bakery'", [])
        .unwrap();
    mac.run_sync_followups().unwrap();
    assert_eq!(category(&mac, "Bakery"), None);
}

#[test]
fn the_categorize_button_leaves_the_guessing_to_the_computer() {
    let (mac, phone, scope, a, _) = seeded();
    mac.upsert_rule("grocer", "Groceries").unwrap();
    let entry = record(&phone, &scope, "button", plan(Op::Categorize)).entry;
    all_applied(&send(&mac, &a, &[entry], &[]));
    mac.run_sync_followups().unwrap();
    let category: Option<String> = mac
        .conn
        .query_row("SELECT category FROM transactions WHERE description='Grocer'", [], |r| r.get(0))
        .unwrap();
    assert_eq!(category.as_deref(), Some("Groceries"));
}

fn reconciliation(i: Ids) -> PlanAction<i64> {
    plan(Op::ReconcileFinish)
        .with(Role::Account, i.checking)
        .set("date", "2026-12-10")
        .set("start", "1000")
        .set("end", "995.50")
}

#[test]
fn a_reconciliation_replays_and_is_asked_when_other_rows_were_ticked() {
    let tick = |phone: &Store, scope: &SyncScope, id: i64| {
        let patch = TransactionPatch {
            cleared: Some(true),
            ..Default::default()
        };
        phone
            .record_sync_transaction(scope, "tick", TransactionAction::Edit { transaction: id, patch }, now())
            .unwrap()
            .entry
    };
    let (mac, phone, scope, a, i) = seeded();
    let entries = [tick(&phone, &scope, i.coffee), record(&phone, &scope, "finish", reconciliation(i)).entry];
    all_applied(&send(&mac, &a, &entries, &[]));
    same(&mac, &phone);

    let (mac, phone, scope, a, i) = seeded();
    let entries = [tick(&phone, &scope, i.coffee), record(&phone, &scope, "finish", reconciliation(i)).entry];
    mac.set_transactions_cleared(&[i.shop], true).unwrap();
    let asked = send(&mac, &a, &entries, &[]);
    assert!(matches!(asked[1].outcome, SyncItemOutcome::Held(_)), "{asked:?}");
    let count: i64 = mac.conn.query_row("SELECT COUNT(*) FROM reconciliations", [], |r| r.get(0)).unwrap();
    assert_eq!(count, 0);
}

#[test]
fn a_reconciliation_that_does_not_balance_is_not_recorded() {
    let (_, phone, scope, _, i) = seeded();
    let before = dump(&phone);
    assert!(
        phone
            .record_sync_transaction(&scope, "finish", TransactionAction::Plan { plan: reconciliation(i) }, now())
            .is_err()
    );
    assert_eq!(dump(&phone), before);
}

/// A move that needs a balance confirmed: the account has a saved balance older than the moved row.
fn moving() -> (Store, Store, SyncScope, SyncAuthority, Ids, PlanAction<i64>) {
    let mut ids = Ids::default();
    let (mac, phone, scope, a) = pair_with(|s| {
        ids.checking = account(s);
        ids.savings = s.find_account_by_name("Emergency Savings").unwrap().unwrap();
        ids.coffee = add(s, ids.checking, "Corner Cafe", "-4.50");
        s.set_account_balance_override(ids.savings, money("500"), day("2026-12-10")).unwrap();
    });
    let preview = phone.preview_account_move(&[ids.coffee], ids.savings, now().date()).unwrap();
    let mut step = plan(Op::AccountMove)
        .with(Role::Transaction, ids.coffee)
        .with(Role::Account, ids.savings)
        .set("operation", "practice-move-1");
    for (n, confirmation) in preview.confirmations.iter().enumerate() {
        step = step.with(Role::Balance, confirmation.account_id).set(&format!("balance.{n}"), "keep");
    }
    assert!(!preview.confirmations.is_empty(), "the fixture needs a review: {}", preview.status);
    (mac, phone, scope, a, ids, step)
}

#[test]
fn a_reviewed_move_replays_with_the_balances_given_on_the_phone() {
    let (mac, phone, scope, a, ids, step) = moving();
    let entry = record(&phone, &scope, "move", step).entry;
    all_applied(&send(&mac, &a, &[entry], &[]));
    same(&mac, &phone);
    let account: i64 = mac
        .conn
        .query_row("SELECT account_id FROM transactions WHERE id=?1", [ids.coffee], |r| r.get(0))
        .unwrap();
    assert_eq!(account, ids.savings);
}

#[test]
fn a_move_is_asked_when_the_balances_it_was_reviewed_against_changed() {
    let (mac, phone, scope, a, ids, step) = moving();
    let entry = record(&phone, &scope, "move", step).entry;
    add(&mac, ids.savings, "Added on the computer", "25");
    let before = data(&mac);
    let asked = send(&mac, &a, &[entry], &[]);
    assert!(
        matches!(held(&asked[0]).hold, SyncHold::FieldsChanged { .. } | SyncHold::MoveNeedsReview),
        "{asked:?}"
    );
    assert_eq!(data(&mac), before);
}

#[test]
fn flipping_a_sign_that_changed_on_the_computer_is_asked() {
    let (mac, phone, scope, a, i) = seeded();
    let entry = record(&phone, &scope, "flip", plan(Op::SignsFlip).with(Role::Transaction, i.shop)).entry;
    mac.update_transaction_amount(i.shop, money("-30")).unwrap();
    let before = data(&mac);
    let asked = send(&mac, &a, &[entry], &[]);
    assert!(matches!(held(&asked[0]).hold, SyncHold::FieldsChanged { .. }));
    assert_eq!(data(&mac), before);
}

#[test]
fn a_comparison_naming_an_account_made_on_the_phone_points_at_the_right_one() {
    let (mac, phone, scope, a, _) = seeded();
    mac.create_account("Elsewhere", AccountType::Checking).unwrap();
    let made = record(
        &phone,
        &scope,
        "make",
        plan(Op::AccountCreate).set("name", "New Pot").set("type", "savings"),
    );
    let id = made.outputs[0].id.get();
    let save = record(&phone, &scope, "save", comparison(id));
    all_applied(&send(&mac, &a, &[made.entry, save.entry], &[]));
    let pot = mac.find_account_by_name("New Pot").unwrap().unwrap();
    assert_eq!(mac.get_comparison_setup().unwrap().setup.unwrap().spending.account_ids, vec![pot]);
}
