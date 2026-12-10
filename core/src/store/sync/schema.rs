use super::*;
use rusqlite::{OptionalExtension, params};
use sha2::{Digest, Sha256};

pub(super) fn digest(value: &impl serde::Serialize) -> Result<String, SyncError> {
    Ok(format!("{:x}", Sha256::digest(serde_json::to_vec(value)?)))
}
pub(super) fn scope_key(scope: &SyncScope) -> Result<String, SyncError> {
    digest(&scope.identity)
}
pub(super) fn identifier(value: &str) -> Result<(), SyncError> {
    if value.is_empty() || value.len() > 128 || !value.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') {
        return Err(SyncError::InvalidInput("invalid sync identity"));
    }
    Ok(())
}
impl Store {
    pub(in crate::store) fn init_sync_schema(&self) -> rusqlite::Result<()> {
        self.atomically(||self.conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS sync_schema_state(id INTEGER PRIMARY KEY CHECK(id=1),version INTEGER NOT NULL);
             INSERT OR IGNORE INTO sync_schema_state VALUES(1,1);
             CREATE TABLE IF NOT EXISTS sync_followups(kind TEXT NOT NULL,row_id INTEGER NOT NULL,PRIMARY KEY(kind,row_id));
             CREATE TABLE IF NOT EXISTS sync_copies(
                 scope_key TEXT PRIMARY KEY, scope_json TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN(0,1)),
                 next_sequence INTEGER NOT NULL DEFAULT 1 CHECK(next_sequence>0), last_applied_sequence INTEGER NOT NULL DEFAULT 0 CHECK(last_applied_sequence>=0));
             CREATE TABLE IF NOT EXISTS sync_base_rows(scope_key TEXT NOT NULL,entity TEXT NOT NULL,row_id INTEGER NOT NULL CHECK(row_id>0),PRIMARY KEY(scope_key,entity,row_id));
             CREATE TABLE IF NOT EXISTS sync_journal(scope_key TEXT NOT NULL,operation_id TEXT NOT NULL,sequence INTEGER NOT NULL,
                 request_digest TEXT NOT NULL,entry_json TEXT NOT NULL,acknowledged INTEGER NOT NULL DEFAULT 0 CHECK(acknowledged IN(0,1)),receipt_json TEXT,
                 PRIMARY KEY(scope_key,operation_id),UNIQUE(scope_key,sequence));
             CREATE TABLE IF NOT EXISTS sync_local_outputs(scope_key TEXT NOT NULL,entity TEXT NOT NULL,row_id INTEGER NOT NULL,
                 operation_id TEXT NOT NULL,slot INTEGER NOT NULL,PRIMARY KEY(scope_key,entity,row_id),UNIQUE(scope_key,operation_id,entity,slot));
             CREATE TABLE IF NOT EXISTS sync_applied(scope_key TEXT NOT NULL,operation_id TEXT NOT NULL,sequence INTEGER NOT NULL,
                 entry_digest TEXT NOT NULL,receipt_json TEXT NOT NULL,PRIMARY KEY(scope_key,operation_id),UNIQUE(scope_key,sequence));
             CREATE TABLE IF NOT EXISTS sync_id_maps(scope_key TEXT NOT NULL,entity TEXT NOT NULL,phone_id INTEGER NOT NULL,
                 producer TEXT NOT NULL,mac_id INTEGER NOT NULL,slot INTEGER NOT NULL,PRIMARY KEY(scope_key,entity,phone_id),UNIQUE(scope_key,producer,entity,slot));"
        ))?;
        let version: i64 = self
            .conn
            .query_row("SELECT version FROM sync_schema_state WHERE id=1", [], |r| r.get(0))?;
        if version != i64::from(SYNC_CONTRACT_VERSION) {
            return Err(rusqlite::Error::InvalidQuery);
        }
        Ok(())
    }
    pub(super) fn sync_schema_fingerprint(&self) -> Result<String, SyncError> {
        let mut query = self
            .conn
            .prepare("SELECT type,name,tbl_name,COALESCE(sql,'') FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name")?;
        let rows = query
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                ))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let user_version: i64 = self.conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        digest(&(SYNC_CONTRACT_VERSION, user_version, rows))
    }
    /// Registers an issued base. Stage 2 must call this only after write approval and under profile exclusion.
    /// Existing view-only exports are never upgraded by this API.
    pub fn register_sync_copy(&self, identity: SyncCopyIdentity) -> Result<SyncScope, SyncError> {
        for id in [&identity.profile_id, &identity.incarnation, &identity.device_id, &identity.copy_id] {
            identifier(id)?;
        }
        self.sync_unit(|| {
            let scope = SyncScope {
                identity,
                contract_version: SYNC_CONTRACT_VERSION,
                schema_fingerprint: self.sync_schema_fingerprint()?,
            };
            let key = scope_key(&scope)?;
            let earlier: Option<String> = self
                .conn
                .query_row("SELECT scope_json FROM sync_copies WHERE scope_key=?1", [&key], |r| r.get(0))
                .optional()?;
            if let Some(raw) = earlier {
                let previous: SyncScope = serde_json::from_str(&raw)?;
                if previous != scope {
                    return Err(SyncError::IncompatibleVersion);
                }
                self.require_sync_scope(&scope)?;
                return Ok(previous);
            }
            self.conn.execute(
                "INSERT INTO sync_copies(scope_key,scope_json) VALUES(?1,?2)",
                params![key, serde_json::to_string(&scope)?],
            )?;
            for entity in SyncEntity::ALL {
                self.conn.execute(
                    &format!(
                        "INSERT INTO sync_base_rows(scope_key,entity,row_id) SELECT ?1,?2,id FROM {}",
                        entity.table()
                    ),
                    params![key, entity.name()],
                )?;
            }
            Ok(scope)
        })
    }
    pub(super) fn require_sync_scope(&self, scope: &SyncScope) -> Result<String, SyncError> {
        for id in [
            &scope.identity.profile_id,
            &scope.identity.incarnation,
            &scope.identity.device_id,
            &scope.identity.copy_id,
        ] {
            identifier(id)?;
        }
        // The contract version says what a recorded change means. A database update on either device
        // doesn't change that, so it must not strand changes already recorded.
        if scope.contract_version != SYNC_CONTRACT_VERSION {
            return Err(SyncError::IncompatibleVersion);
        }
        let key = scope_key(scope)?;
        let saved: Option<(String, bool)> = self
            .conn
            .query_row("SELECT scope_json,active FROM sync_copies WHERE scope_key=?1", [&key], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .optional()?;
        let Some((raw, true)) = saved else { return Err(SyncError::UnknownCopy) };
        if serde_json::from_str::<SyncScope>(&raw)? != *scope {
            return Err(SyncError::UnknownCopy);
        }
        Ok(key)
    }
    pub(super) fn local_sync_reference(&self, key: &str, entity: SyncEntity, id: i64) -> Result<SyncReference, SyncError> {
        let id = SyncRowId::new(id)?;
        let producer: Option<String> = self
            .conn
            .query_row(
                "SELECT operation_id FROM sync_local_outputs WHERE scope_key=?1 AND entity=?2 AND row_id=?3",
                params![key, entity.name(), id.get()],
                |r| r.get(0),
            )
            .optional()?;
        if producer.is_some() {
            return Ok(SyncReference { id, created_by: producer });
        }
        let base: bool = self.conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM sync_base_rows WHERE scope_key=?1 AND entity=?2 AND row_id=?3)",
            params![key, entity.name(), id.get()],
            |r| r.get(0),
        )?;
        if !base {
            return Err(SyncError::InvalidInput("reference was not in the issued base or recorded locally"));
        }
        Ok(SyncReference { id, created_by: None })
    }
    pub(super) fn resolve_sync_reference(&self, key: &str, entity: SyncEntity, reference: &SyncReference) -> Result<i64, SyncError> {
        let id = if let Some(producer) = &reference.created_by {
            identifier(producer)?;
            let mapped: Option<i64> = self
                .conn
                .query_row(
                    "SELECT mac_id FROM sync_id_maps WHERE scope_key=?1 AND entity=?2 AND phone_id=?3 AND producer=?4",
                    params![key, entity.name(), reference.id.get(), producer],
                    |r| r.get(0),
                )
                .optional()?;
            match mapped {
                Some(id) => id,
                // A change given up never creates its row, so nothing will ever supply it.
                None if self.discarded_sync_change(key, producer)? => {
                    return Err(SyncError::Held(SyncHold::MissingReference { entity, id: reference.id }));
                }
                None => {
                    return Err(SyncError::Held(SyncHold::DependencyPending {
                        operation_id: producer.clone(),
                    }));
                }
            }
        } else {
            let base: bool = self.conn.query_row(
                "SELECT EXISTS(SELECT 1 FROM sync_base_rows WHERE scope_key=?1 AND entity=?2 AND row_id=?3)",
                params![key, entity.name(), reference.id.get()],
                |r| r.get(0),
            )?;
            if !base {
                return Err(SyncError::Held(SyncHold::MissingReference { entity, id: reference.id }));
            }
            reference.id.get()
        };
        let exists: bool = self
            .conn
            .query_row(&format!("SELECT EXISTS(SELECT 1 FROM {} WHERE id=?1)", entity.table()), [id], |r| {
                r.get(0)
            })?;
        if !exists {
            return Err(SyncError::Held(SyncHold::MissingReference { entity, id: reference.id }));
        }
        Ok(id)
    }
    /// Refuses export while local changes are unresolved. Stage 2 must also wire this into replica replacement.
    /// Acknowledgement never deletes entries.
    pub fn ensure_no_pending_sync_changes(&self) -> Result<(), SyncError> {
        let pending: bool = self
            .conn
            .query_row("SELECT EXISTS(SELECT 1 FROM sync_journal WHERE acknowledged=0)", [], |r| r.get(0))?;
        if pending {
            return Err(SyncError::PendingChanges);
        }
        Ok(())
    }
}
