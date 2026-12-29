//! Trial, notice and cancellation details of a recurring item, and the deadlines they give.

use super::{next_occurrence, Store, StoredRecurring};
use chrono::{Duration, NaiveDate};
use rusqlite::params;

const MAX_LEAD_DAYS: u32 = 365;
const MAX_NOTE_CHARS: usize = 500;
const MAX_URL_CHARS: usize = 2000;

/// What a person may record about a recurring item beyond its amount and schedule. All optional.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct RecurringDetails {
    pub trial_ends_on: Option<NaiveDate>,
    /// How many days before a renewal (or the trial's end) the provider must be told.
    pub notice_days: Option<u32>,
    /// Remind this many days before the deadline, or before the renewal when there is none.
    pub remind_days: Option<u32>,
    /// The provider's cancel or help page. Only ever a web address, and only opened by the person.
    pub cancel_url: Option<String>,
    pub note: Option<String>,
}

/// A date worth reminding about — see `Store::deadline_reminders`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DeadlineReminder {
    pub recurring_id: i64,
    pub opaque_id: String,
    pub merchant: String,
    pub remind_on: NaiveDate,
    pub deadline: NaiveDate,
    /// True for a last day to decide; false for a plain renewal.
    pub decide: bool,
}

fn is_web_address(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    let Some(rest) = lower.strip_prefix("https://").or_else(|| lower.strip_prefix("http://")) else {
        return false;
    };
    let host = rest.split(['/', '?', '#']).next().unwrap_or_default();
    !host.is_empty() && url.len() <= MAX_URL_CHARS && !url.chars().any(|c| c.is_whitespace() || c.is_control())
}

/// The next day by which a decision is needed: the trial's end less the notice while that is still
/// ahead, otherwise the first renewal whose notice day has not gone by. `None` when nothing recorded
/// gives a date, or the item is confirmed canceled.
pub fn decide_by(item: &StoredRecurring, today: NaiveDate) -> Option<NaiveDate> {
    if item.status == "canceled" {
        return None;
    }
    let notice = item.details.notice_days.map(|d| Duration::days(d.into()));
    let mut from = today;
    if let Some(end) = item.details.trial_ends_on.filter(|end| *end >= today) {
        let by = end - notice.unwrap_or_else(Duration::zero);
        if by >= today {
            return Some(by);
        }
        from = end + Duration::days(1);
    }
    let notice = notice?;
    let mut renewal = next_occurrence(item.anchor_date, &item.cadence, from);
    while renewal - notice < today {
        renewal = next_occurrence(item.anchor_date, &item.cadence, renewal + Duration::days(1));
    }
    Some(renewal - notice)
}

impl Store {
    /// Replaces the item's details. The date a cancellation was confirmed is kept; it follows the status.
    pub fn set_recurring_details(&self, id: i64, details: &RecurringDetails) -> rusqlite::Result<()> {
        let refuse = |message: &str| Err(rusqlite::Error::InvalidParameterName(message.to_string()));
        if details.notice_days.is_some_and(|d| d > MAX_LEAD_DAYS) || details.remind_days.is_some_and(|d| d > MAX_LEAD_DAYS) {
            return refuse("Enter a number of days from 0 to 365.");
        }
        if details.note.as_ref().is_some_and(|n| n.chars().count() > MAX_NOTE_CHARS) {
            return refuse("Keep the note to 500 characters or fewer.");
        }
        if details.cancel_url.as_ref().is_some_and(|u| !is_web_address(u)) {
            return refuse("Enter a web address that starts with https:// or http://.");
        }
        self.conn.execute(
            "INSERT INTO recurring_details (recurring_id, trial_ends_on, notice_days, remind_days, cancel_url, note)
             SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE EXISTS(SELECT 1 FROM recurring WHERE id = ?1)
             ON CONFLICT(recurring_id) DO UPDATE SET trial_ends_on = ?2, notice_days = ?3, remind_days = ?4,
                 cancel_url = ?5, note = ?6",
            params![
                id,
                details.trial_ends_on.map(|d| d.to_string()),
                details.notice_days,
                details.remind_days,
                details.cancel_url,
                details.note
            ],
        )?;
        Ok(())
    }

    /// Upcoming deadlines of the bills that ask to be reminded, soonest reminder first.
    pub fn deadline_reminders(&self, today: NaiveDate) -> rusqlite::Result<Vec<DeadlineReminder>> {
        let mut found = Vec::new();
        for item in self.list_recurring(today)? {
            let Some(lead) = item.details.remind_days else { continue };
            if item.status == "canceled" || !item.amount.is_sign_negative() {
                continue;
            }
            let (deadline, decide) = match decide_by(&item, today) {
                Some(by) => (by, true),
                None => (item.next_date, false),
            };
            let opaque_id = self.conn.query_row(
                "SELECT opaque_id FROM reminder_identities WHERE recurring_id = ?1",
                params![item.id],
                |row| row.get(0),
            )?;
            found.push(DeadlineReminder {
                recurring_id: item.id,
                opaque_id,
                merchant: item.merchant,
                remind_on: deadline - Duration::days(lead.into()),
                deadline,
                decide,
            });
        }
        found.sort_by(|a, b| a.remind_on.cmp(&b.remind_on).then_with(|| a.merchant.cmp(&b.merchant)));
        Ok(found)
    }
}
