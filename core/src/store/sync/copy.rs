//! Copies issued to a phone that may send changes back, and what the computer keeps about them.
use super::{
    schema::{digest, identifier, scope_key},
    *,
};
use rusqlite::{OptionalExtension, params};
use std::path::Path;

impl Store {
    /// Registers an issued base for one phone and writes the matching copy. Only that scope travels.
    /// `editable` is false while phone editing is off: the copy then refuses changes like any other.
    /// Call only for a phone approved to make changes, under profile exclusion.
    pub fn export_sync_copy(&self, dest: &Path, identity: SyncCopyIdentity, editable: bool) -> Result<SyncScope, String> {
        let scope = self.register_sync_copy(identity).map_err(|e| e.to_string())?;
        let key = scope_key(&scope).map_err(|e| e.to_string())?;
        self.export_copy_for_phone(dest, Some(&key), !editable)?;
        Ok(scope)
    }

    /// The scope a phone's copy was issued under, or `None` for a copy that can't send changes.
    pub fn issued_sync_scope(&self) -> Result<Option<SyncScope>, SyncError> {
        let raw: Option<String> = self
            .conn
            .query_row("SELECT scope_json FROM sync_copies WHERE active=1", [], |r| r.get(0))
            .optional()?;
        Ok(raw.map(|raw| serde_json::from_str(&raw)).transpose()?)
    }

    /// Stops accepting new changes from a phone's earlier copies. Receipts and mappings stay, so an
    /// old request can still be answered.
    pub fn retire_sync_copies(&self, device_id: &str, keep: &[&str]) -> Result<(), SyncError> {
        identifier(device_id)?;
        self.sync_unit(|| {
            let mut query = self.conn.prepare("SELECT scope_key,scope_json FROM sync_copies WHERE active=1")?;
            let copies = query
                .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            for (key, raw) in copies {
                let scope: SyncScope = serde_json::from_str(&raw)?;
                if scope.identity.device_id == device_id && !keep.contains(&scope.identity.copy_id.as_str()) {
                    self.conn.execute("UPDATE sync_copies SET active=0 WHERE scope_key=?1", [&key])?;
                    self.conn.execute("DELETE FROM sync_base_rows WHERE scope_key=?1", [&key])?;
                }
            }
            Ok(())
        })
    }

    /// The answer already given for exactly this entry, whatever has changed since. The caller must
    /// first check that the entry's copy is still admitted.
    pub fn saved_sync_answer(&self, entry: &SyncEntry) -> Result<Option<SyncReceipt>, SyncError> {
        self.validate_sync_entry(entry)?;
        let saved: Option<(String, String)> = self
            .conn
            .query_row(
                "SELECT entry_digest,receipt_json FROM sync_applied WHERE scope_key=?1 AND operation_id=?2",
                params![scope_key(&entry.scope)?, entry.operation_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        let Some((saved, raw)) = saved else { return Ok(None) };
        if saved != digest(entry)? {
            return Err(SyncError::OperationReuse);
        }
        Ok(Some(serde_json::from_str(&raw)?))
    }

    /// The sequence of the last change applied from an active copy.
    pub fn sync_applied_through(&self, scope: &SyncScope) -> Result<u64, SyncError> {
        let last: Option<i64> = self
            .conn
            .query_row(
                "SELECT last_applied_sequence FROM sync_copies WHERE scope_key=?1 AND active=1",
                [scope_key(scope)?],
                |r| r.get(0),
            )
            .optional()?;
        last.map(|last| last as u64).ok_or(SyncError::UnknownCopy)
    }
}
