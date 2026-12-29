use super::*;
use crate::store::{decide_by, RecurringDetails};

fn day(s: &str) -> NaiveDate {
    s.parse().unwrap()
}

fn bill(store: &Store, merchant: &str, cadence: &str, anchor: &str) -> i64 {
    store
        .create_recurring(merchant, None, "-10.00".parse().unwrap(), cadence, day(anchor), None)
        .unwrap()
}

fn details(trial: Option<&str>, notice: Option<u32>, remind: Option<u32>) -> RecurringDetails {
    RecurringDetails {
        trial_ends_on: trial.map(day),
        notice_days: notice,
        remind_days: remind,
        ..Default::default()
    }
}

fn only(store: &Store, today: &str) -> StoredRecurring {
    store.list_recurring(day(today)).unwrap().remove(0)
}

#[test]
fn details_are_kept_and_an_ordinary_edit_does_not_wipe_them() {
    let store = Store::open_in_memory().unwrap();
    let id = bill(&store, "Streaming", "monthly", "2026-10-15");
    let mut saved = details(Some("2026-10-10"), Some(3), Some(2));
    saved.cancel_url = Some("https://example.com/cancel".into());
    saved.note = Some("Family plan".into());
    store.set_recurring_details(id, &saved).unwrap();

    store
        .update_recurring(id, "Streaming+", None, "-12".parse().unwrap(), "monthly", day("2026-10-15"), None)
        .unwrap();

    assert_eq!(only(&store, "2026-10-01").details, saved);
}

#[test]
fn an_item_without_details_has_none() {
    let store = Store::open_in_memory().unwrap();
    bill(&store, "Water", "monthly", "2026-10-15");
    let item = only(&store, "2026-10-01");
    assert_eq!(item.details, RecurringDetails::default());
    assert_eq!(item.cancel_confirmed_on, None);
    assert_eq!(decide_by(&item, day("2026-10-01")), None, "missing dates invent nothing");
}

#[test]
fn deleting_an_item_deletes_its_details() {
    let store = Store::open_in_memory().unwrap();
    let id = bill(&store, "Streaming", "monthly", "2026-10-15");
    store.set_recurring_details(id, &details(None, Some(3), None)).unwrap();
    store.delete_recurring(id).unwrap();
    let again = bill(&store, "Other", "monthly", "2026-10-15");
    assert_eq!(only(&store, "2026-10-01").details, RecurringDetails::default(), "item {again}");
    let left: i64 = store.conn.query_row("SELECT COUNT(*) FROM recurring_details", [], |r| r.get(0)).unwrap();
    assert_eq!(left, 0);
}

#[test]
fn details_refuse_addresses_that_are_not_web_pages_and_unreasonable_values() {
    let store = Store::open_in_memory().unwrap();
    let id = bill(&store, "Streaming", "monthly", "2026-10-15");
    for url in ["javascript:alert(1)", "file:///c:/x", "example.com", "https://", "http://a b"] {
        let mut bad = details(None, None, None);
        bad.cancel_url = Some(url.into());
        assert!(store.set_recurring_details(id, &bad).is_err(), "{url}");
    }
    assert!(store.set_recurring_details(id, &details(None, Some(366), None)).is_err());
    assert!(store.set_recurring_details(id, &details(None, None, Some(366))).is_err());
    let mut long = details(None, None, None);
    long.note = Some("x".repeat(501));
    assert!(store.set_recurring_details(id, &long).is_err());
}

#[test]
fn a_trial_is_decided_by_its_end_less_the_notice_and_a_renewal_after_it() {
    let store = Store::open_in_memory().unwrap();
    let id = bill(&store, "Streaming", "monthly", "2026-10-15");
    store.set_recurring_details(id, &details(Some("2026-10-15"), Some(3), None)).unwrap();

    assert_eq!(decide_by(&only(&store, "2026-10-01"), day("2026-10-01")), Some(day("2026-10-12")));
    // The trial is over: the next renewal governs, and once its notice day has gone, the one after.
    assert_eq!(decide_by(&only(&store, "2026-10-20"), day("2026-10-20")), Some(day("2026-11-12")));
    assert_eq!(decide_by(&only(&store, "2026-11-13"), day("2026-11-13")), Some(day("2026-12-12")));
}

#[test]
fn renewal_deadlines_follow_leap_years_and_a_changed_cadence() {
    let store = Store::open_in_memory().unwrap();
    let id = bill(&store, "Domain", "annual", "2028-02-29");
    store.set_recurring_details(id, &details(None, Some(1), None)).unwrap();

    assert_eq!(decide_by(&only(&store, "2029-01-01"), day("2029-01-01")), Some(day("2029-02-27")));
    assert_eq!(decide_by(&only(&store, "2031-12-01"), day("2031-12-01")), Some(day("2032-02-28")));

    store
        .update_recurring(id, "Domain", None, "-10".parse().unwrap(), "monthly", day("2028-02-29"), None)
        .unwrap();
    assert_eq!(decide_by(&only(&store, "2029-01-01"), day("2029-01-01")), Some(day("2029-01-28")));
}

#[test]
fn a_canceled_item_has_no_deadline_but_one_still_to_be_canceled_does() {
    let store = Store::open_in_memory().unwrap();
    let id = bill(&store, "Streaming", "monthly", "2026-10-15");
    store.set_recurring_details(id, &details(None, Some(3), None)).unwrap();

    store.set_recurring_status(id, "cancelling").unwrap();
    assert!(decide_by(&only(&store, "2026-10-01"), day("2026-10-01")).is_some());
    store.set_recurring_status(id, "canceled").unwrap();
    assert_eq!(decide_by(&only(&store, "2026-10-01"), day("2026-10-01")), None);
}

#[test]
fn confirming_a_cancellation_records_the_date_and_undoing_it_clears_it() {
    let store = Store::open_in_memory().unwrap();
    let id = bill(&store, "Streaming", "monthly", "2026-10-15");
    let today = chrono::Local::now().date_naive();

    store.set_recurring_status(id, "cancelling").unwrap();
    assert_eq!(only(&store, "2026-10-01").cancel_confirmed_on, None);
    store.set_recurring_status(id, "canceled").unwrap();
    assert_eq!(only(&store, "2026-10-01").cancel_confirmed_on, Some(today));
    store.set_recurring_status(id, "keep").unwrap();
    assert_eq!(only(&store, "2026-10-01").cancel_confirmed_on, None);
}

#[test]
fn a_charge_after_a_confirmed_cancellation_is_flagged_and_left_in_place() {
    let store = Store::open_in_memory().unwrap();
    let account = store.get_or_create_account("Everyday Checking", AccountType::Checking).unwrap();
    let id = bill(&store, "Streaming", "monthly", "2026-09-15");
    store.set_recurring_status(id, "canceled").unwrap();
    store
        .conn
        .execute("UPDATE recurring_details SET cancel_confirmed_on = '2026-09-20'", [])
        .unwrap();
    let flagged = |today: &str| store.recurring_matches(day(today)).unwrap()[0].charged_after_cancel;
    let charge = |date: &str| {
        let tx = Transaction {
            date: day(date),
            description: "STREAMING 1234".to_string(),
            amount: "-10.00".parse().unwrap(),
            category: None,
        };
        store.create_transaction(account, &tx, None).unwrap();
    };

    charge("2026-09-15");
    assert!(!flagged("2026-09-21"), "charged before it was canceled");
    charge("2026-10-15");
    assert!(flagged("2026-10-16"));
    assert_eq!(store.all_transactions().unwrap().len(), 2);
}

#[test]
fn a_confirmed_cancellation_leaves_the_totals_but_one_still_to_be_canceled_does_not() {
    let store = Store::open_in_memory().unwrap();
    let id = bill(&store, "Streaming", "monthly", "2026-10-15");
    store.set_recurring_status(id, "cancelling").unwrap();
    assert_eq!(store.recurring_totals().unwrap().monthly_expense, "10".parse().unwrap());
    store.set_recurring_status(id, "canceled").unwrap();
    assert_eq!(store.recurring_totals().unwrap().monthly_expense, "0".parse().unwrap());
}

#[test]
fn a_deadline_reminder_needs_its_lead_time_and_counts_back_from_the_deadline() {
    let store = Store::open_in_memory().unwrap();
    let quiet = bill(&store, "Quiet", "monthly", "2026-10-15");
    store.set_recurring_details(quiet, &details(None, Some(3), None)).unwrap();
    let trial = bill(&store, "Trial", "monthly", "2026-10-15");
    store
        .set_recurring_details(trial, &details(Some("2026-10-15"), Some(3), Some(2)))
        .unwrap();
    let renewal = bill(&store, "Annual", "annual", "2026-11-01");
    store.set_recurring_details(renewal, &details(None, None, Some(30))).unwrap();

    let found = store.deadline_reminders(day("2026-10-01")).unwrap();

    let summary: Vec<_> = found.iter().map(|d| (d.merchant.as_str(), d.remind_on, d.deadline, d.decide)).collect();
    assert_eq!(
        summary,
        vec![
            ("Annual", day("2026-10-02"), day("2026-11-01"), false),
            ("Trial", day("2026-10-10"), day("2026-10-12"), true),
        ]
    );
    assert!(found.iter().all(|d| !d.opaque_id.is_empty()));
}

#[test]
fn details_arrive_with_an_older_database_and_travel_with_every_copy() {
    use crate::store::DatabaseKey;
    let dir = std::env::temp_dir().join(format!("vaultspend-details-copy-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("data.db");

    // A database written before these tables existed.
    let store = Store::open(&path).unwrap();
    let id = bill(&store, "Streaming", "monthly", "2026-10-15");
    store
        .conn
        .execute_batch("DROP TRIGGER recurring_details_delete; DROP TABLE recurring_details; DROP TABLE alert_secret;")
        .unwrap();
    drop(store);

    let store = Store::open(&path).unwrap();
    assert_eq!(only(&store, "2026-10-01").details, RecurringDetails::default());
    let saved = details(Some("2026-10-15"), Some(3), Some(2));
    store.set_recurring_details(id, &saved).unwrap();
    let salt = store.alert_salt().unwrap();
    let (backup, protected) = (dir.join("backup.db"), dir.join("protected.db"));
    store.backup_to(&backup).unwrap();
    store.export_encrypted_copy(&protected, &[7; 32]).unwrap();
    drop(store);

    for copy in [
        Store::open(&path).unwrap(),
        Store::open(&backup).unwrap(),
        Store::open_with_key(&protected, DatabaseKey::Raw(&[7; 32])).unwrap(),
    ] {
        assert_eq!(only(&copy, "2026-10-01").details, saved);
        assert_eq!(copy.alert_salt().unwrap(), salt, "what was already sent stays recognised");
    }
    let _ = std::fs::remove_dir_all(&dir);
}
