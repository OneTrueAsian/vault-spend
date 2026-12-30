//! Receipts attached to transactions (VS-47). Details and content are separate tables, so listing never
//! reads a file. Both go with their transaction through `ON DELETE CASCADE`.

use super::Store;
use crate::receipts::{PROFILE_LIMIT_BYTES, PreparedReceipt, ReceiptError, safe_display_name};
use chrono::NaiveDateTime;
use rusqlite::{OptionalExtension, Row, params};
use sha2::{Digest, Sha256};

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct ReceiptInfo {
    pub id: i64,
    pub transaction_id: i64,
    pub name: String,
    pub kind: String,
    pub byte_size: i64,
    pub added_at: String,
}

const COLUMNS: &str = "id, transaction_id, name, kind, byte_size, added_at";

fn info(row: &Row<'_>) -> rusqlite::Result<ReceiptInfo> {
    Ok(ReceiptInfo {
        id: row.get(0)?,
        transaction_id: row.get(1)?,
        name: row.get(2)?,
        kind: row.get(3)?,
        byte_size: row.get(4)?,
        added_at: row.get(5)?,
    })
}

fn checksum(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

fn database(error: rusqlite::Error) -> ReceiptError {
    ReceiptError::Database(error.to_string())
}

impl Store {
    pub(super) fn migrate_add_receipts_if_missing(&self) -> rusqlite::Result<()> {
        self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS receipts (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 transaction_id INTEGER NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
                 name TEXT NOT NULL,
                 kind TEXT NOT NULL,
                 byte_size INTEGER NOT NULL,
                 sha256 TEXT NOT NULL,
                 added_at TEXT NOT NULL
             );
             CREATE INDEX IF NOT EXISTS idx_receipts_transaction ON receipts(transaction_id);
             CREATE TABLE IF NOT EXISTS receipt_contents (
                 receipt_id INTEGER PRIMARY KEY REFERENCES receipts(id) ON DELETE CASCADE,
                 content BLOB NOT NULL
             );",
        )
    }

    pub fn add_receipt(&self, transaction_id: i64, name: &str, file: &PreparedReceipt, now: NaiveDateTime) -> Result<ReceiptInfo, ReceiptError> {
        self.add_receipt_within(PROFILE_LIMIT_BYTES, transaction_id, name, file, now)
    }

    /// `add_receipt` with the profile's limit passed in, so tests don't need 250 MB.
    pub(super) fn add_receipt_within(
        &self,
        limit: u64,
        transaction_id: i64,
        name: &str,
        file: &PreparedReceipt,
        now: NaiveDateTime,
    ) -> Result<ReceiptInfo, ReceiptError> {
        // The checks and both inserts are one unit, so the limit holds and no half receipt is left.
        self.atomically(|| {
            let live: bool = self.conn.query_row(
                "SELECT EXISTS(SELECT 1 FROM transactions WHERE id = ?1 AND deleted_at IS NULL)",
                params![transaction_id],
                |r| r.get(0),
            )?;
            if !live {
                return Ok(Err(ReceiptError::NoSuchTransaction));
            }
            let generated: bool = self.conn.query_row(
                "SELECT EXISTS(SELECT 1 FROM debt_payments WHERE generated_transaction_id = ?1)",
                params![transaction_id],
                |r| r.get(0),
            )?;
            if generated {
                return Ok(Err(ReceiptError::NotAllowed));
            }
            let used: i64 = self
                .conn
                .query_row("SELECT COALESCE(SUM(byte_size), 0) FROM receipts", [], |r| r.get(0))?;
            if used as u64 + file.bytes.len() as u64 > limit {
                return Ok(Err(ReceiptError::ProfileFull));
            }
            let added = self.conn.query_row(
                &format!(
                    "INSERT INTO receipts (transaction_id, name, kind, byte_size, sha256, added_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6) RETURNING {COLUMNS}"
                ),
                params![
                    transaction_id,
                    safe_display_name(name, file.kind),
                    file.kind.as_str(),
                    file.bytes.len() as i64,
                    checksum(&file.bytes),
                    now.to_string()
                ],
                info,
            )?;
            self.conn.execute(
                "INSERT INTO receipt_contents (receipt_id, content) VALUES (?1, ?2)",
                params![added.id, file.bytes],
            )?;
            Ok(Ok(added))
        })
        .map_err(database)?
    }

    pub fn list_receipts(&self, transaction_id: i64) -> rusqlite::Result<Vec<ReceiptInfo>> {
        self.conn
            .prepare(&format!("SELECT {COLUMNS} FROM receipts WHERE transaction_id = ?1 ORDER BY id"))?
            .query_map(params![transaction_id], info)?
            .collect()
    }

    pub fn receipt_content(&self, id: i64) -> Result<(ReceiptInfo, Vec<u8>), ReceiptError> {
        let found = self
            .conn
            .query_row(&format!("SELECT {COLUMNS}, sha256 FROM receipts WHERE id = ?1"), params![id], |r| {
                Ok((info(r)?, r.get::<_, String>(6)?))
            })
            .optional()
            .map_err(database)?;
        let (receipt, expected) = found.ok_or(ReceiptError::NoSuchReceipt)?;
        let content: Option<Vec<u8>> = self
            .conn
            .query_row("SELECT content FROM receipt_contents WHERE receipt_id = ?1", params![id], |r| r.get(0))
            .optional()
            .map_err(database)?;
        match content {
            Some(content) if checksum(&content) == expected => Ok((receipt, content)),
            _ => Err(ReceiptError::Damaged),
        }
    }

    pub fn remove_receipt(&self, id: i64) -> rusqlite::Result<()> {
        self.conn.execute("DELETE FROM receipts WHERE id = ?1", params![id]).map(|_| ())
    }

    /// The live transactions that have at least one receipt.
    pub fn transaction_ids_with_receipts(&self) -> rusqlite::Result<Vec<i64>> {
        self.conn
            .prepare(
                "SELECT DISTINCT r.transaction_id FROM receipts r JOIN transactions t ON t.id = r.transaction_id
                 WHERE t.deleted_at IS NULL ORDER BY r.transaction_id",
            )?
            .query_map([], |r| r.get(0))?
            .collect()
    }

    /// Frees the space held by receipts of transactions deleted a day or more before `now`. The wait is
    /// for Undo, which may still be on screen in another window on this profile.
    pub fn purge_receipts_of_deleted_transactions(&self, now: NaiveDateTime) -> rusqlite::Result<usize> {
        self.conn.execute(
            "DELETE FROM receipts WHERE transaction_id IN (SELECT id FROM transactions WHERE deleted_at <= ?1)",
            params![(now - chrono::Duration::days(1)).to_string()],
        )
    }
}
