//! What the optional notifications are about. Each is found with the figures the screens already show;
//! wording, privacy and "was it sent" belong to the app.

use super::{normalize_description, Store, UiStateKey};
use chrono::{Duration, NaiveDate};
use rusqlite::{params, OptionalExtension};
use rust_decimal::Decimal;
use std::str::FromStr;

/// Cash Flow's own starting range.
const FORECAST_DAYS: i64 = 30;
/// A large charge is news only this long; older ones arriving by import stay quiet.
const LARGE_CHARGE_DAYS: i64 = 7;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct AlertSwitches {
    pub budgets: bool,
    pub low_balance: bool,
    pub large_charges: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AlertCandidate {
    /// Close to (`over: false`) or past this month's limit.
    Budget {
        category: String,
        over: bool,
    },
    /// The first forecast day below the safe-to-spend buffer.
    LowBalance {
        date: NaiveDate,
    },
    LargeCharge {
        date: NaiveDate,
        amount: Decimal,
        payee: String,
    },
}

impl AlertCandidate {
    /// What "already told" is remembered by: a budget level once a month, a low balance once a month,
    /// and a charge by what it is rather than its row number, so entering it again is not news.
    pub fn key(&self, today: NaiveDate) -> String {
        let month = today.format("%Y-%m");
        match self {
            Self::Budget { category, over } => format!("budget|{month}|{over}|{category}"),
            Self::LowBalance { .. } => format!("balance|{month}"),
            Self::LargeCharge { date, amount, payee } => {
                format!("large|{date}|{}|{}", amount.normalize(), normalize_description(payee))
            }
        }
    }
}

impl Store {
    pub fn alert_candidates(&self, today: NaiveDate, switches: AlertSwitches) -> rusqlite::Result<Vec<AlertCandidate>> {
        use chrono::Datelike;
        let mut found = Vec::new();
        if switches.budgets {
            for alert in self.budget_alerts_for_month(today.year(), today.month())? {
                found.push(AlertCandidate::Budget {
                    over: alert.level == "over",
                    category: alert.category,
                });
            }
        }
        if switches.low_balance {
            let forecast = self.bill_aware_forecast(today, FORECAST_DAYS)?;
            let buffer = self
                .get_ui_state(UiStateKey::SafeToSpendBuffer)?
                .and_then(|v| Decimal::from_str(v.trim()).ok())
                .filter(|v| *v > Decimal::ZERO)
                .unwrap_or_default();
            // With neither bills nor enough history the forecast is a flat line that says nothing.
            if forecast.uses_recurring || forecast.enough_history {
                if let Some(point) = forecast.points.iter().find(|p| p.balance < buffer) {
                    found.push(AlertCandidate::LowBalance { date: point.date });
                }
            }
        }
        if switches.large_charges {
            let since = today - Duration::days(LARGE_CHARGE_DAYS - 1);
            let mut stmt = self.conn.prepare(
                "SELECT date, amount, description FROM transactions
                 WHERE id = ?1 AND deleted_at IS NULL AND date >= ?2 AND date <= ?3",
            )?;
            for flag in self.open_anomaly_flags()?.into_iter().filter(|f| f.kind == "large") {
                let row = stmt
                    .query_row(params![flag.transaction_id, since.to_string(), today.to_string()], |r| {
                        Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))
                    })
                    .optional()?;
                if let Some((date, amount, payee)) = row {
                    found.push(AlertCandidate::LargeCharge {
                        date: NaiveDate::parse_from_str(&date, "%Y-%m-%d").expect("date stored by this crate must be valid"),
                        amount: Decimal::from_str(&amount).expect("amount stored by this crate must be valid"),
                        payee,
                    });
                }
            }
        }
        Ok(found)
    }

    /// A random value made with the database, so the markers kept outside it reveal nothing.
    pub fn alert_salt(&self) -> rusqlite::Result<String> {
        self.conn.query_row("SELECT salt FROM alert_secret WHERE id = 1", [], |row| row.get(0))
    }
}
