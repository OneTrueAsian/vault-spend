use super::*;
use crate::store::{AlertCandidate, AlertSwitches, UiStateKey};

fn day(s: &str) -> NaiveDate {
    s.parse().unwrap()
}

const BUDGETS: AlertSwitches = AlertSwitches {
    budgets: true,
    low_balance: false,
    large_charges: false,
};
const BALANCE: AlertSwitches = AlertSwitches {
    budgets: false,
    low_balance: true,
    large_charges: false,
};
const LARGE: AlertSwitches = AlertSwitches {
    budgets: false,
    low_balance: false,
    large_charges: true,
};

fn spend(store: &Store, account: i64, date: &str, description: &str, amount: &str, category: &str) -> i64 {
    let tx = Transaction {
        date: day(date),
        description: description.to_string(),
        amount: amount.parse().unwrap(),
        category: Some(category.to_string()),
    };
    store.create_transaction(account, &tx, None).unwrap()
}

fn checking(store: &Store) -> i64 {
    store.get_or_create_account("Everyday Checking", AccountType::Checking).unwrap()
}

#[test]
fn a_budget_close_to_or_over_its_limit_is_found_once_per_level_and_month() {
    let store = Store::open_in_memory().unwrap();
    let account = checking(&store);
    store.set_budget("Dining Out", "2026-10", "100".parse().unwrap(), "flexible").unwrap();
    spend(&store, account, "2026-10-05", "Cafe", "-85", "Dining Out");

    let found = store.alert_candidates(day("2026-10-10"), BUDGETS).unwrap();
    assert_eq!(
        found,
        vec![AlertCandidate::Budget {
            category: "Dining Out".into(),
            over: false
        }]
    );
    let close = found[0].key(day("2026-10-10"));
    assert_eq!(close, found[0].key(day("2026-10-30")), "the same all month");
    assert_ne!(close, found[0].key(day("2026-11-01")));

    spend(&store, account, "2026-10-11", "Cafe", "-30", "Dining Out");
    let over = store.alert_candidates(day("2026-10-12"), BUDGETS).unwrap();
    assert_eq!(
        over,
        vec![AlertCandidate::Budget {
            category: "Dining Out".into(),
            over: true
        }]
    );
    assert_ne!(over[0].key(day("2026-10-12")), close);
}

#[test]
fn a_switch_that_is_off_finds_nothing() {
    let store = Store::open_in_memory().unwrap();
    let account = checking(&store);
    store.set_budget("Dining Out", "2026-10", "10".parse().unwrap(), "flexible").unwrap();
    spend(&store, account, "2026-10-05", "Cafe", "-85", "Dining Out");

    assert!(store.alert_candidates(day("2026-10-10"), AlertSwitches::default()).unwrap().is_empty());
    assert!(store.alert_candidates(day("2026-10-10"), LARGE).unwrap().is_empty());
}

#[test]
fn a_forecast_below_the_buffer_is_found_on_the_first_day_it_happens() {
    let store = Store::open_in_memory().unwrap();
    let account = checking(&store);
    spend(&store, account, "2026-10-01", "Opening", "500", "Income");
    store
        .create_recurring("Rent", None, "-450".parse().unwrap(), "monthly", day("2026-10-20"), Some(account))
        .unwrap();
    assert!(store.alert_candidates(day("2026-10-10"), BALANCE).unwrap().is_empty(), "stays above zero");

    store.set_ui_state(UiStateKey::SafeToSpendBuffer, "100").unwrap();
    let found = store.alert_candidates(day("2026-10-10"), BALANCE).unwrap();

    assert_eq!(found, vec![AlertCandidate::LowBalance { date: day("2026-10-20") }]);
    assert_eq!(found[0].key(day("2026-10-10")), found[0].key(day("2026-10-19")), "once a month");
}

#[test]
fn a_recent_large_charge_is_found_unless_dismissed_and_keeps_its_key_when_entered_again() {
    let store = Store::open_in_memory().unwrap();
    let account = checking(&store);
    for date in ["2026-08-01", "2026-08-15", "2026-09-01"] {
        spend(&store, account, date, "Corner Shop", "-20", "Shopping");
    }
    spend(&store, account, "2026-09-05", "Old Splurge", "-900", "Shopping");
    let recent = spend(&store, account, "2026-10-08", "Gadget Hut", "-950", "Shopping");

    let found = store.alert_candidates(day("2026-10-10"), LARGE).unwrap();
    assert_eq!(found.len(), 1, "an old one is not announced: {found:?}");
    let key = found[0].key(day("2026-10-10"));
    assert!(matches!(&found[0], AlertCandidate::LargeCharge { payee, .. } if payee == "Gadget Hut"));

    store.delete_transaction(recent, "2026-10-09T10:00:00".parse().unwrap()).unwrap();
    let again = spend(&store, account, "2026-10-08", "Gadget Hut", "-950", "Shopping");
    let found = store.alert_candidates(day("2026-10-10"), LARGE).unwrap();
    assert_eq!(found[0].key(day("2026-10-12")), key, "the same charge entered again");

    store.dismiss_anomaly(again, "large").unwrap();
    assert!(store.alert_candidates(day("2026-10-10"), LARGE).unwrap().is_empty());
}

#[test]
fn the_secret_that_hides_sent_markers_is_set_once() {
    let store = Store::open_in_memory().unwrap();
    let first = store.alert_salt().unwrap();
    assert_eq!(first.len(), 32);
    assert_eq!(store.alert_salt().unwrap(), first);
}
