use super::*;

fn add(store: &Store, account: i64, date: &str, description: &str, category: Option<&str>) -> i64 {
    let tx = Transaction {
        date: date.parse().unwrap(),
        description: description.to_string(),
        amount: "-4.50".parse().unwrap(),
        category: category.map(str::to_string),
    };
    store.create_transaction(account, &tx, None).unwrap()
}

fn checking(store: &Store) -> i64 {
    store.get_or_create_account("Everyday Checking", AccountType::Checking).unwrap()
}

#[test]
fn past_payees_are_grouped_and_the_most_used_comes_first() {
    let store = Store::open_in_memory().unwrap();
    let account = checking(&store);
    add(&store, account, "2026-09-01", "Corner Cafe 4821", Some("Dining Out"));
    add(&store, account, "2026-09-08", "corner  cafe 1190", Some("Dining Out"));
    add(&store, account, "2026-09-20", "Book Nook", Some("Shopping"));

    let payees = store.payee_suggestions().unwrap();

    assert_eq!(payees.len(), 2);
    assert_eq!(payees[0].description, "corner  cafe 1190", "shown as last written");
    assert_eq!(payees[0].uses, 2);
    assert_eq!(payees[1].description, "Book Nook");
}

#[test]
fn a_payees_usual_category_is_the_one_it_was_last_filed_under() {
    let store = Store::open_in_memory().unwrap();
    let account = checking(&store);
    add(&store, account, "2026-09-01", "Target", Some("Groceries"));
    add(&store, account, "2026-09-08", "Target", Some("Groceries"));
    add(&store, account, "2026-09-20", "Target", Some("Shopping"));
    add(&store, account, "2026-09-25", "Target", None);

    assert_eq!(store.payee_suggestions().unwrap()[0].category.as_deref(), Some("Shopping"));
}

#[test]
fn a_payee_never_filed_gets_the_category_the_rules_would_give_it() {
    let store = Store::open_in_memory().unwrap();
    let account = checking(&store);
    add(&store, account, "2026-09-01", "Ferrywood Coffee", None);
    store.upsert_rule("ferrywood", "Dining Out").unwrap();

    assert_eq!(store.payee_suggestions().unwrap()[0].category.as_deref(), Some("Dining Out"));
}

#[test]
fn deleted_and_transfer_transactions_are_never_suggested() {
    let store = Store::open_in_memory().unwrap();
    let account = checking(&store);
    let savings = store.get_or_create_account("Savings", AccountType::Savings).unwrap();
    let gone = add(&store, account, "2026-09-01", "Old Gym", Some("Health"));
    store.delete_transaction(gone, "2026-09-02T10:00:00".parse().unwrap()).unwrap();
    add(&store, account, "2026-09-03", "To savings", Some("Transfer"));
    let out = add(&store, account, "2026-09-04", "Move out", None);
    let tx = Transaction {
        date: "2026-09-04".parse().unwrap(),
        description: "Move in".to_string(),
        amount: "4.50".parse().unwrap(),
        category: None,
    };
    let into = store.create_transaction(savings, &tx, None).unwrap();
    assert!(store.link_transfer(out, into).unwrap());

    assert!(store.payee_suggestions().unwrap().is_empty());
}
