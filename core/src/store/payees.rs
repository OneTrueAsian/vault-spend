//! Past payees, for the suggestions shown while adding a transaction.

use super::{normalize_description, Store, LIVE_TRANSFER_LEG_IDS_SQL};
use std::collections::HashMap;

/// One payee the profile has used before — see `Store::payee_suggestions`.
#[derive(Debug, Clone, PartialEq)]
pub struct PayeeSuggestion {
    /// As most recently written.
    pub description: String,
    /// The category it was last filed under; if it never was, what the rules would give it.
    pub category: Option<String>,
    pub uses: usize,
}

impl Store {
    /// Every payee in the live transactions, most used first and then most recent. Descriptions
    /// that differ only by case, spacing or a trailing number are one payee. Transfers,
    /// debt-payment bookkeeping rows and deleted transactions are left out.
    pub fn payee_suggestions(&self) -> rusqlite::Result<Vec<PayeeSuggestion>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT description, category, date FROM transactions
             WHERE deleted_at IS NULL AND (category IS NULL OR category <> 'Transfer')
                   AND id NOT IN ({LIVE_TRANSFER_LEG_IDS_SQL})
                   AND id NOT IN (SELECT generated_transaction_id FROM debt_payments)
             ORDER BY date, id"
        ))?;
        let rows = stmt.query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, Option<String>>(1)?, row.get::<_, String>(2)?))
        })?;

        // Oldest first, so each later row replaces what an earlier one said.
        let mut payees: HashMap<String, (PayeeSuggestion, String)> = HashMap::new();
        for row in rows {
            let (description, category, date) = row?;
            let key = normalize_description(&description);
            if key.is_empty() {
                continue;
            }
            let (payee, last) = payees.entry(key).or_insert_with(|| {
                (
                    PayeeSuggestion {
                        description: String::new(),
                        category: None,
                        uses: 0,
                    },
                    String::new(),
                )
            });
            payee.description = description.trim().to_string();
            payee.uses += 1;
            *last = date;
            if category.is_some() {
                payee.category = category;
            }
        }

        let rules = self.load_rules()?;
        let mut result: Vec<(PayeeSuggestion, String)> = payees.into_values().collect();
        result.sort_by(|(a, a_last), (b, b_last)| {
            b.uses
                .cmp(&a.uses)
                .then_with(|| b_last.cmp(a_last))
                .then_with(|| a.description.cmp(&b.description))
        });
        Ok(result
            .into_iter()
            .map(|(mut payee, _)| {
                if payee.category.is_none() {
                    payee.category = rules.categorize(&payee.description);
                }
                payee
            })
            .collect())
    }
}
