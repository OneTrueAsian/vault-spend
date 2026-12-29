//! The optional notifications besides bill reminders: budgets, a low forecast, an unusually large charge
//! and trial or renewal deadlines. Core finds them; this decides the wording, what a locked or protected
//! profile may show, and what this device has already been told. No notification carries an amount.
use budget_core::store::{AlertCandidate, AlertSwitches, DeadlineReminder, Store};
use chrono::{Duration, NaiveDate, NaiveDateTime};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;

use crate::commands::AppStateHandle;
use crate::device_settings::{DeviceSettings, DeviceSettingsStore};

pub const ALERT_TITLE: &str = "Vault Spend";
pub const DEADLINE_TITLE: &str = "Trial or renewal";
/// The hour a phone shows a scheduled reminder, the same as for bills.
#[cfg(any(mobile, test))]
const PHONE_HOUR: u32 = 9;
/// Longer than any condition a mark stands for can last.
const MARK_DAYS: i64 = 400;

/// One notification, with the marks to remember once it is shown.
#[derive(Debug, Clone, PartialEq)]
pub struct Notice {
    pub title: &'static str,
    pub body: String,
    pub marks: Vec<String>,
    /// When a phone should show it; `None` means now.
    pub at: Option<NaiveDateTime>,
}

fn switches(settings: &DeviceSettings) -> AlertSwitches {
    AlertSwitches {
        budgets: settings.alert_budgets,
        low_balance: settings.alert_low_balance,
        large_charges: settings.alert_large_charges,
    }
}

/// Whether there is anything to look for, so an app with every switch off does no work.
pub fn wanted(settings: &DeviceSettings) -> bool {
    settings.alert_budgets || settings.alert_low_balance || settings.alert_large_charges || settings.tray_enabled
}

fn mark(salt: &str, key: &str) -> String {
    Sha256::digest(format!("{salt}\n{key}"))
        .iter()
        .take(16)
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn day_name(date: NaiveDate) -> String {
    date.format("%b %-d").to_string()
}

fn show_names(store: &Store) -> bool {
    !store.is_encrypted() || store.show_bill_names_in_reminders().unwrap_or(false)
}

/// Notifications about how things stand now that this device has not been told about.
fn condition_notices(
    store: &Store,
    settings: &DeviceSettings,
    sent: &BTreeMap<String, String>,
    salt: &str,
    today: NaiveDate,
) -> Result<Vec<Notice>, String> {
    let names = show_names(store);
    let new: Vec<(AlertCandidate, String)> = store
        .alert_candidates(today, switches(settings))
        .map_err(|e| e.to_string())?
        .into_iter()
        .map(|c| {
            let m = mark(salt, &c.key(today));
            (c, m)
        })
        .filter(|(_, m)| !sent.contains_key(m))
        .collect();
    let notice = |body: String, marks: Vec<String>| Notice {
        title: ALERT_TITLE,
        body,
        marks,
        at: None,
    };
    let mut out = Vec::new();

    let budgets: Vec<(&str, bool, &String)> = new
        .iter()
        .filter_map(|(c, m)| match c {
            AlertCandidate::Budget { category, over } => Some((category.as_str(), *over, m)),
            _ => None,
        })
        .collect();
    if !budgets.is_empty() {
        let body = match budgets.as_slice() {
            [(category, true, _)] if names => format!("{category} is over its budget."),
            [(category, false, _)] if names => format!("{category} is close to its budget."),
            [_] => "A budget needs a look.".to_string(),
            many => format!("{} budgets are close to or over their limits.", many.len()),
        };
        out.push(notice(body, budgets.iter().map(|b| b.2.clone()).collect()));
    }

    for (candidate, m) in &new {
        if let AlertCandidate::LowBalance { date } = candidate {
            let body = if names {
                format!("Your forecast balance runs low on {}.", day_name(*date))
            } else {
                "Your forecast balance is running low.".to_string()
            };
            out.push(notice(body, vec![m.clone()]));
        }
    }

    let large: Vec<(&str, &String)> = new
        .iter()
        .filter_map(|(c, m)| match c {
            AlertCandidate::LargeCharge { payee, .. } => Some((payee.as_str(), m)),
            _ => None,
        })
        .collect();
    if !large.is_empty() {
        let body = match large.as_slice() {
            [(payee, _)] if names => format!("Unusually large charge at {payee}."),
            [_] => "A charge looks unusually large.".to_string(),
            many => format!("{} unusually large charges to check.", many.len()),
        };
        out.push(notice(body, large.iter().map(|l| l.1.clone()).collect()));
    }
    Ok(out)
}

fn deadline_body(deadline: &DeadlineReminder, names: bool) -> String {
    if !names {
        return "A trial or renewal needs a decision soon.".to_string();
    }
    if deadline.decide {
        format!("{}: decide by {}.", deadline.merchant, day_name(deadline.deadline))
    } else {
        format!("{} renews {}.", deadline.merchant, day_name(deadline.deadline))
    }
}

fn deadline_mark(salt: &str, deadline: &DeadlineReminder) -> String {
    mark(salt, &format!("deadline|{}|{}", deadline.opaque_id, deadline.deadline))
}

/// Everything a computer should show today. Deadlines go with the bill reminders' switch.
pub fn due_notices(store: &Store, settings: &DeviceSettings, profile_id: &str, today: NaiveDate) -> Result<Vec<Notice>, String> {
    let salt = store.alert_salt().map_err(|e| e.to_string())?;
    let sent = settings.alert_markers.get(profile_id).cloned().unwrap_or_default();
    let mut out = condition_notices(store, settings, &sent, &salt, today)?;
    if settings.tray_enabled {
        for deadline in store.deadline_reminders(today).map_err(|e| e.to_string())? {
            let m = deadline_mark(&salt, &deadline);
            if deadline.remind_on <= today && today <= deadline.deadline && !sent.contains_key(&m) {
                let body = deadline_body(&deadline, show_names(store));
                out.push(Notice {
                    title: DEADLINE_TITLE,
                    body,
                    marks: vec![m],
                    at: None,
                });
            }
        }
    }
    Ok(out)
}

/// What a phone is handed: today's conditions to show now, and deadlines scheduled ahead, since it
/// cannot check while closed. A deadline still pending is planned again, so it follows any edit; one
/// whose time has passed was shown.
#[cfg(any(mobile, test))]
pub fn phone_notices(store: &Store, settings: &DeviceSettings, profile_id: &str, now: NaiveDateTime) -> Result<Vec<Notice>, String> {
    let today = now.date();
    let salt = store.alert_salt().map_err(|e| e.to_string())?;
    let sent = settings.alert_markers.get(profile_id).cloned().unwrap_or_default();
    let mut out = condition_notices(store, settings, &sent, &salt, today)?;
    if !settings.tray_enabled {
        return Ok(out);
    }
    for deadline in store.deadline_reminders(today).map_err(|e| e.to_string())? {
        let m = deadline_mark(&salt, &deadline);
        if sent.get(&m).is_some_and(|on| !pending(on, now)) {
            continue;
        }
        let Some(time) = deadline.remind_on.max(today).and_hms_opt(PHONE_HOUR, 0, 0) else {
            continue;
        };
        let at = (time > now).then_some(time);
        let body = deadline_body(&deadline, show_names(store));
        out.push(Notice {
            title: DEADLINE_TITLE,
            body,
            marks: vec![m],
            at,
        });
    }
    Ok(out)
}

/// Remembers what was shown, or scheduled for `day`. Old marks are dropped: nothing they cover can recur.
pub fn remember(settings: &mut DeviceSettings, profile_id: &str, marks: &[String], day: NaiveDate) {
    let kept = settings.alert_markers.entry(profile_id.to_string()).or_default();
    let oldest = (day - Duration::days(MARK_DAYS)).to_string();
    kept.retain(|_, on| *on >= oldest);
    for m in marks {
        kept.insert(m.clone(), day.to_string());
    }
}

/// Remembers a phone notice: the day it was shown, or the time the system is waiting to show it.
#[cfg(any(mobile, test))]
pub fn remember_phone(settings: &mut DeviceSettings, profile_id: &str, notice: &Notice, now: NaiveDateTime) {
    remember(settings, profile_id, &notice.marks, notice.at.map_or(now.date(), |t| t.date()));
    if let Some(at) = notice.at {
        let kept = settings.alert_markers.entry(profile_id.to_string()).or_default();
        for m in &notice.marks {
            kept.insert(m.clone(), at.format("%Y-%m-%dT%H:%M:%S").to_string());
        }
    }
}

/// Whether a mark is a scheduled time that has not come. A bare date is something already shown.
#[cfg(any(mobile, test))]
fn pending(mark: &str, now: NaiveDateTime) -> bool {
    mark.parse::<NaiveDateTime>().is_ok_and(|t| t > now)
}

/// Clearing the slots takes every waiting notification with it, so those were never shown.
#[cfg(any(mobile, test))]
pub fn forget_pending(settings: &mut DeviceSettings, now: NaiveDateTime) {
    for kept in settings.alert_markers.values_mut() {
        kept.retain(|_, on| !pending(on, now));
    }
}

/// The open profile's registry id.
pub fn open_profile_id(paths: &crate::config::AppPaths) -> Option<String> {
    let db = paths.db_path.lock().unwrap_or_else(|e| e.into_inner()).clone();
    crate::profiles::list_profiles(&paths.config_path, &db)
        .into_iter()
        .find(|p| p.db_path == db)
        .map(|p| p.id)
}

/// Sends what is due for the open profile and remembers it. A locked or closed profile sends nothing.
/// The session is held through delivery so nothing is shown after a lock completes.
pub fn run_alert_check(
    runtime: &AppStateHandle,
    paths: &crate::config::AppPaths,
    device: &DeviceSettingsStore,
    today: NaiveDate,
    mut send: impl FnMut(&str, &str) -> Result<(), String>,
) -> Result<(), String> {
    if !wanted(&device.snapshot()) {
        return Ok(());
    }
    let Ok(session) = runtime.lock() else { return Ok(()) };
    let Some(profile_id) = open_profile_id(paths) else { return Ok(()) };
    let mut failed = None;
    device.update(|settings| match due_notices(&session.store, settings, &profile_id, today) {
        Ok(notices) => {
            for notice in notices {
                if send(notice.title, &notice.body).is_ok() {
                    remember(settings, &profile_id, &notice.marks, today);
                }
            }
        }
        Err(e) => failed = Some(e),
    })?;
    failed.map_or(Ok(()), Err)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{commands::AppState, config::AppPaths, runtime::AppRuntime};
    use budget_core::models::{AccountType, Transaction};
    use std::sync::{atomic::AtomicU64, Mutex};

    fn day(s: &str) -> NaiveDate {
        s.parse().unwrap()
    }

    fn overspent(store: &Store) {
        let account = store.get_or_create_account("Everyday Checking", AccountType::Checking).unwrap();
        store.set_budget("Dining Out", "2026-10", "50".parse().unwrap(), "flexible").unwrap();
        let tx = Transaction {
            date: day("2026-10-05"),
            description: "Secret Cafe".into(),
            amount: "-80.25".parse().unwrap(),
            category: Some("Dining Out".into()),
        };
        store.create_transaction(account, &tx, None).unwrap();
    }

    fn trial(store: &Store) {
        let id = store
            .create_recurring("Streamly", None, "-10".parse().unwrap(), "monthly", day("2026-10-15"), None)
            .unwrap();
        let details = budget_core::store::RecurringDetails {
            trial_ends_on: Some(day("2026-10-15")),
            notice_days: Some(3),
            remind_days: Some(2),
            ..Default::default()
        };
        store.set_recurring_details(id, &details).unwrap();
    }

    struct Fixture {
        dir: std::path::PathBuf,
        paths: AppPaths,
        device: DeviceSettingsStore,
        runtime: AppStateHandle,
    }

    fn fixture(name: &str, fill: impl Fn(&Store)) -> Fixture {
        let dir = std::env::temp_dir().join(format!("alerts-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let db = dir.join("vaultspend.db");
        let paths = AppPaths {
            config_path: dir.join("config.json"),
            db_path: Mutex::new(db.clone()),
            generation: AtomicU64::new(0),
        };
        let device = DeviceSettingsStore::load(dir.join("device-settings.json"));
        let runtime = AppRuntime::no_profile_open();
        let state = AppState::open(&db).unwrap();
        fill(&state.store);
        runtime.install(state);
        Fixture { dir, paths, device, runtime }
    }

    fn check(f: &Fixture, today: &str) -> Vec<String> {
        let mut sent = Vec::new();
        run_alert_check(&f.runtime, &f.paths, &f.device, day(today), |title, body| {
            sent.push(format!("{title}: {body}"));
            Ok(())
        })
        .unwrap();
        sent
    }

    #[test]
    fn nothing_is_sent_until_a_switch_is_on_and_each_thing_only_once() {
        let f = fixture("once", overspent);
        assert!(check(&f, "2026-10-10").is_empty(), "everything is off by default");
        f.device.update(|s| s.alert_budgets = true).unwrap();
        assert_eq!(check(&f, "2026-10-10"), ["Vault Spend: Dining Out is over its budget."]);
        assert!(check(&f, "2026-10-11").is_empty());

        // Nothing readable about the money or the payee is left in the device file.
        let text = std::fs::read_to_string(f.dir.join("device-settings.json")).unwrap();
        // The marks are random hex, which cannot spell the amount's decimal point.
        for forbidden in ["Dining", "Secret Cafe", "80.25", "budget|"] {
            assert!(!text.contains(forbidden), "leaked {forbidden}: {text}");
        }
        // A restart reads the marks back.
        let again = DeviceSettingsStore::load(f.dir.join("device-settings.json"));
        assert_eq!(again.snapshot().alert_markers, f.device.snapshot().alert_markers);
    }

    #[test]
    fn a_locked_profile_sends_nothing() {
        let f = fixture("locked", overspent);
        f.device.update(|s| s.alert_budgets = true).unwrap();
        f.runtime.lock_profile("default");
        assert!(check(&f, "2026-10-10").is_empty());
    }

    #[test]
    fn a_failed_delivery_is_tried_again() {
        let f = fixture("retry", overspent);
        f.device.update(|s| s.alert_budgets = true).unwrap();
        run_alert_check(&f.runtime, &f.paths, &f.device, day("2026-10-10"), |_, _| Err("offline".into())).unwrap();
        assert_eq!(check(&f, "2026-10-10").len(), 1);
    }

    #[test]
    fn a_deadline_reminder_goes_with_bill_reminders_from_its_lead_day() {
        let f = fixture("deadline", trial);
        assert!(check(&f, "2026-10-11").is_empty(), "bill reminders are off");
        f.device.update(|s| s.tray_enabled = true).unwrap();
        assert!(check(&f, "2026-10-09").is_empty(), "too early");
        assert_eq!(check(&f, "2026-10-10"), ["Trial or renewal: Streamly: decide by Oct 12."]);
        assert!(check(&f, "2026-10-11").is_empty());
    }

    #[test]
    fn a_phone_is_handed_a_deadline_ahead_and_keeps_it_on_the_same_day() {
        let store = Store::open_in_memory().unwrap();
        trial(&store);
        overspent(&store);
        let mut settings = DeviceSettings {
            tray_enabled: true,
            alert_budgets: true,
            ..Default::default()
        };
        let now = day("2026-10-06").and_hms_opt(12, 0, 0).unwrap();

        let plan = phone_notices(&store, &settings, "p", now).unwrap();
        assert_eq!(plan.len(), 2, "{plan:?}");
        assert_eq!(plan[0].at, None, "a condition is shown now");
        assert_eq!(plan[1].at, day("2026-10-10").and_hms_opt(9, 0, 0));

        for notice in &plan {
            remember_phone(&mut settings, "p", notice, now);
        }
        assert_eq!(phone_notices(&store, &settings, "p", now).unwrap(), vec![plan[1].clone()]);
    }

    #[test]
    fn editing_the_lead_days_moves_a_deadline_that_is_still_pending() {
        let store = Store::open_in_memory().unwrap();
        trial(&store);
        let mut settings = DeviceSettings {
            tray_enabled: true,
            ..Default::default()
        };
        let now = day("2026-10-06").and_hms_opt(12, 0, 0).unwrap();
        let plan = phone_notices(&store, &settings, "p", now).unwrap();
        remember_phone(&mut settings, "p", &plan[0], now);

        let item = store.list_recurring(now.date()).unwrap().remove(0);
        let mut details = item.details.clone();
        details.remind_days = Some(4);
        store.set_recurring_details(item.id, &details).unwrap();
        assert_eq!(
            phone_notices(&store, &settings, "p", now).unwrap()[0].at,
            day("2026-10-08").and_hms_opt(9, 0, 0)
        );

        // Once its time has gone by it was shown, and is not sent again.
        let later = day("2026-10-10").and_hms_opt(12, 0, 0).unwrap();
        assert!(phone_notices(&store, &settings, "p", later).unwrap().is_empty());
    }

    #[test]
    fn a_reminder_cleared_from_the_phone_before_its_time_is_still_owed() {
        let store = Store::open_in_memory().unwrap();
        trial(&store);
        let mut settings = DeviceSettings {
            tray_enabled: true,
            ..Default::default()
        };
        let now = day("2026-10-06").and_hms_opt(12, 0, 0).unwrap();
        let plan = phone_notices(&store, &settings, "p", now).unwrap();
        remember_phone(&mut settings, "p", &plan[0], now);

        // Reminders are switched off before the day, which clears the slot, and on again after it.
        forget_pending(&mut settings, day("2026-10-07").and_hms_opt(12, 0, 0).unwrap());
        let later = day("2026-10-11").and_hms_opt(12, 0, 0).unwrap();
        let again = phone_notices(&store, &settings, "p", later).unwrap();
        assert_eq!(again.len(), 1, "{again:?}");
        assert_eq!(again[0].at, None);

        // One that was shown stays remembered when the slots are cleared later.
        remember_phone(&mut settings, "p", &again[0], later);
        forget_pending(&mut settings, later);
        assert!(phone_notices(&store, &settings, "p", later).unwrap().is_empty());
    }
}
