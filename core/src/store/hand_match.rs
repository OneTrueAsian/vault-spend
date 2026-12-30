//! Pairing the bank's rows with transactions still waiting for them (see `awaiting_bank`), so a purchase
//! added by hand is counted once. A pair is only ever a suggestion: the person confirms it.

use super::Store;
use crate::models::Transaction;
use chrono::NaiveDate;
use rusqlite::{OptionalExtension, params};
use rust_decimal::Decimal;
use std::collections::hash_map::Entry;
use std::collections::{HashMap, HashSet};
use std::str::FromStr;

/// How far apart, in days either way, the entry and the bank's row may be dated.
pub const MATCH_WINDOW_DAYS: i64 = 7;

/// One row of an import, with the account it is going into.
pub struct BankRow<'a> {
    pub index: usize,
    pub account_id: i64,
    pub transaction: &'a Transaction,
    pub pending: bool,
}

/// A waiting transaction offered for one row.
#[derive(Debug, Clone, PartialEq)]
pub struct HandMatch {
    pub index: usize,
    pub transaction_id: i64,
    pub date: NaiveDate,
    pub description: String,
    pub amount: Decimal,
    /// It has a category or splits already, so the row needs none.
    pub categorized: bool,
}

impl Store {
    /// At most one waiting transaction per row and one row per transaction, in row order.
    ///
    /// Also stops a transaction waiting once a posted row repeats it exactly: the bank has listed it, so a
    /// later purchase of the same amount must not be offered it. Done here, since a file holding only repeats
    /// is never committed.
    pub fn suggest_hand_matches(&self, rows: &[BankRow]) -> rusqlite::Result<Vec<HandMatch>> {
        // A row the account already has exactly is a repeat, and so is the transaction it repeats.
        let mut repeats = HashSet::new();
        let mut taken = HashSet::new();
        for row in rows {
            let same = self.matching_transaction_ids(row.account_id, row.transaction)?;
            if !same.is_empty() {
                repeats.insert(row.index);
                if !row.pending {
                    for &id in &same {
                        self.set_awaiting_bank(id, false)?;
                    }
                }
                taken.extend(same);
            }
        }

        let mut waiting: HashMap<i64, Vec<HandMatch>> = HashMap::new();
        let mut candidates = Vec::new();
        for row in rows.iter().filter(|row| !repeats.contains(&row.index)) {
            let entries = match waiting.entry(row.account_id) {
                Entry::Occupied(known) => known.into_mut(),
                Entry::Vacant(slot) => slot.insert(self.waiting_transactions(row.account_id)?),
            };
            for entry in entries.iter() {
                let days = (row.transaction.date - entry.date).num_days().abs();
                if entry.amount == row.transaction.amount && days <= MATCH_WINDOW_DAYS && !taken.contains(&entry.transaction_id) {
                    let found = HandMatch {
                        index: row.index,
                        ..entry.clone()
                    };
                    candidates.push(((row.pending, days, entry.transaction_id, row.index), found));
                }
            }
        }
        // Posted rows first, so an unticked pending row can't hold the entry the posted one needs.
        candidates.sort_by_key(|(order, _)| *order);

        let mut paired = HashSet::new();
        let mut found: Vec<HandMatch> = candidates
            .into_iter()
            .map(|(_, found)| found)
            .filter(|found| {
                !paired.contains(&found.index) && !taken.contains(&found.transaction_id) && {
                    paired.insert(found.index);
                    taken.insert(found.transaction_id);
                    true
                }
            })
            .collect();
        found.sort_by_key(|found| found.index);
        Ok(found)
    }

    /// Whether the transaction already has a category (or splits), and whether it has a note: what a
    /// matched row has to fill. Both false for an unknown id, which the write then refuses.
    pub fn match_has_category_and_note(&self, id: i64) -> rusqlite::Result<(bool, bool)> {
        self.conn
            .query_row(
                "SELECT category IS NOT NULL OR EXISTS(SELECT 1 FROM transaction_splits s WHERE s.transaction_id = transactions.id),
                        TRIM(COALESCE(notes, '')) <> ''
                 FROM transactions WHERE id = ?1",
                params![id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map(Option::unwrap_or_default)
    }

    /// The account's live waiting transactions; `index` is filled in per row.
    fn waiting_transactions(&self, account_id: i64) -> rusqlite::Result<Vec<HandMatch>> {
        let mut query = self.conn.prepare_cached(
            "SELECT id, date, description, amount,
                    category IS NOT NULL OR EXISTS(SELECT 1 FROM transaction_splits s WHERE s.transaction_id = transactions.id)
             FROM transactions WHERE account_id = ?1 AND awaiting_bank = 1 AND deleted_at IS NULL",
        )?;
        query
            .query_map(params![account_id], |r| {
                Ok(HandMatch {
                    index: 0,
                    transaction_id: r.get(0)?,
                    date: NaiveDate::parse_from_str(&r.get::<_, String>(1)?, "%Y-%m-%d").expect("date stored by this crate must be valid"),
                    description: r.get(2)?,
                    amount: Decimal::from_str(&r.get::<_, String>(3)?).expect("amount stored by this crate must be valid"),
                    categorized: r.get(4)?,
                })
            })?
            .collect()
    }
}
