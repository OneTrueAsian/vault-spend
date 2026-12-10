//! The copy of a profile that goes to the phone app.
use super::{Store, encryption};
use rusqlite::{Connection, OptionalExtension};
use std::path::Path;

const VIEW_ONLY: &str = "view_only_copy";

impl Store {
    /// A new file holding this database as the phone should get it: protected the same way, with the
    /// live-price key left behind. Never overwrites, and leaves nothing behind if it fails.
    pub fn export_phone_copy(&self, dest: &Path) -> Result<(), String> {
        if dest.exists() {
            return Err("the phone copy already exists".into());
        }
        self.ensure_no_pending_sync_changes().map_err(|e| e.to_string())?;
        let result = self.backup_to(dest).and_then(|()| self.strip_for_phone(dest)).map_err(|e| e.to_string());
        if result.is_err() {
            let _ = std::fs::remove_file(dest);
        }
        result
    }

    fn strip_for_phone(&self, copy: &Path) -> rusqlite::Result<()> {
        let connection = Connection::open(copy)?;
        if let Some(key) = &self.db_key {
            connection.execute_batch(&encryption::key_pragma(key))?;
        }
        // VACUUM rewrites the file, so the cleared value isn't left behind in unused space.
        connection.execute_batch(&format!(
            "DELETE FROM sync_journal;
             DELETE FROM sync_local_outputs;
             DELETE FROM sync_applied;
             DELETE FROM sync_id_maps;
             DELETE FROM sync_base_rows;
             DELETE FROM sync_copies;
             UPDATE live_price_settings SET api_key = NULL;
             INSERT OR REPLACE INTO profile_ui_state (key, value) VALUES ('{VIEW_ONLY}', datetime('now'));
             VACUUM;"
        ))
    }

    /// When this file was copied from a computer (UTC), or `None` for a file that can be changed.
    pub fn view_only_since(&self) -> rusqlite::Result<Option<String>> {
        self.conn
            .query_row("SELECT value FROM profile_ui_state WHERE key = ?1", [VIEW_ONLY], |row| row.get(0))
            .optional()
    }

    /// Run on every open: a copy from a computer refuses changes, since the next copy would lose them.
    pub(super) fn enforce_view_only(&self) -> rusqlite::Result<()> {
        if self.view_only_since()?.is_some() {
            self.conn.pragma_update(None, "query_only", true)?;
        }
        Ok(())
    }

    /// For what belongs to this device rather than the data: reminders shown and screen choices.
    pub(super) fn even_if_view_only<T>(&self, write: impl FnOnce() -> rusqlite::Result<T>) -> rusqlite::Result<T> {
        let view_only: bool = self.conn.query_row("PRAGMA query_only", [], |row| row.get(0))?;
        if !view_only {
            return write();
        }
        self.conn.pragma_update(None, "query_only", false)?;
        let result = write();
        self.conn.pragma_update(None, "query_only", true)?;
        result
    }

    /// Carries the reminders this phone already showed from its previous copy, so a new copy
    /// doesn't announce them again. Both files must be unprotected.
    pub fn keep_reminder_marks_from(&self, previous: &Path) -> rusqlite::Result<()> {
        self.even_if_view_only(|| {
            self.conn.execute("ATTACH DATABASE ?1 AS previous KEY ''", [previous.to_string_lossy()])?;
            let copied = self
                .conn
                .execute("INSERT OR IGNORE INTO main.reminders_sent SELECT * FROM previous.reminders_sent", []);
            self.conn.execute_batch("DETACH DATABASE previous;")?;
            copied.map(|_| ())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::DatabaseKey;

    const KEY: [u8; 32] = [7; 32];
    const SECRET: &str = "PRICEKEY-DO-NOT-SEND-1234567890";

    fn folder(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("phone-copy-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn filled(path: &Path, key: DatabaseKey<'_>) -> Store {
        let plain = path.with_extension("plain");
        let store = Store::open(match key {
            DatabaseKey::Plaintext => path,
            _ => &plain,
        })
        .unwrap();
        store.set_live_price_settings("alpha_vantage", Some(SECRET)).unwrap();
        store
            .create_recurring("Water", None, "-42.00".parse().unwrap(), "monthly", "2026-12-20".parse().unwrap(), None)
            .unwrap();
        let DatabaseKey::Raw(raw) = key else { return store };
        store.export_encrypted_copy(path, raw).unwrap();
        Store::open_with_key(path, key).unwrap()
    }

    #[test]
    fn the_copy_has_the_data_but_not_the_price_key_even_in_unused_space() {
        let dir = folder("plain");
        let source = filled(&dir.join("source.db"), DatabaseKey::Plaintext);
        let copy = dir.join("copy.db");
        source.export_phone_copy(&copy).unwrap();

        let bytes = std::fs::read(&copy).unwrap();
        assert!(
            !bytes.windows(SECRET.len()).any(|w| w == SECRET.as_bytes()),
            "the key is still in the file"
        );
        let opened = Store::open_with_key(&copy, DatabaseKey::Plaintext).unwrap();
        assert_eq!(opened.get_live_price_settings().unwrap().api_key, None);
        assert_eq!(opened.list_recurring("2026-12-08".parse().unwrap()).unwrap().len(), 1);
        assert_eq!(opened.schema_user_version().unwrap(), source.schema_user_version().unwrap());
        assert_eq!(
            source.get_live_price_settings().unwrap().api_key.as_deref(),
            Some(SECRET),
            "the computer keeps its key"
        );
    }

    #[test]
    fn a_protected_profile_stays_protected_with_the_same_key() {
        let dir = folder("protected");
        let source = filled(&dir.join("source.db"), DatabaseKey::Raw(&KEY));
        let copy = dir.join("copy.db");
        source.export_phone_copy(&copy).unwrap();

        assert!(crate::store::file_looks_encrypted(&copy).unwrap());
        let opened = Store::open_with_key(&copy, DatabaseKey::Raw(&KEY)).unwrap();
        assert_eq!(opened.get_live_price_settings().unwrap().api_key, None);
        assert_eq!(opened.list_recurring("2026-12-08".parse().unwrap()).unwrap().len(), 1);
    }

    #[test]
    fn an_existing_file_is_never_overwritten() {
        let dir = folder("existing");
        let source = filled(&dir.join("source.db"), DatabaseKey::Plaintext);
        let copy = dir.join("copy.db");
        std::fs::write(&copy, b"mine").unwrap();
        assert!(source.export_phone_copy(&copy).is_err());
        assert_eq!(std::fs::read(&copy).unwrap(), b"mine");
    }

    fn copy_of(name: &str, key: DatabaseKey<'_>) -> (std::path::PathBuf, std::path::PathBuf) {
        let dir = folder(name);
        let source = filled(&dir.join("source.db"), key);
        let copy = dir.join("copy.db");
        source.export_phone_copy(&copy).unwrap();
        assert_eq!(source.view_only_since().unwrap(), None, "the computer's own data stays writable");
        (dir, copy)
    }

    #[test]
    fn the_copy_cannot_be_changed_however_it_is_opened() {
        for (name, protected) in [("view-plain", false), ("view-key", true)] {
            let key = || if protected { DatabaseKey::Raw(&KEY) } else { DatabaseKey::Plaintext };
            let (_, copy) = copy_of(name, key());
            let opened = Store::open_with_key(&copy, key()).unwrap();
            assert!(opened.view_only_since().unwrap().is_some());
            let refused = opened.set_live_price_settings("alpha_vantage", Some("x")).unwrap_err();
            assert!(refused.to_string().contains("readonly"), "{refused}");
        }
        let (_, copy) = copy_of("view-reopen", DatabaseKey::Plaintext);
        assert!(
            Store::open(&copy)
                .unwrap()
                .create_recurring("New", None, "-1".parse().unwrap(), "monthly", "2026-12-20".parse().unwrap(), None)
                .is_err()
        );
    }

    #[test]
    fn the_phones_own_notes_can_still_be_saved_and_survive_the_next_copy() {
        let (dir, copy) = copy_of("notes", DatabaseKey::Plaintext);
        let old = Store::open(&copy).unwrap();
        let due = "2026-12-20".parse().unwrap();
        old.mark_reminder_sent(1, due, "2026-12-17".parse().unwrap()).unwrap();
        old.set_show_bill_names_in_reminders(true).unwrap();
        assert!(
            old.set_live_price_settings("alpha_vantage", Some("x")).is_err(),
            "still view only afterwards"
        );
        drop(old);

        let newer = dir.join("newer.db");
        Store::open(dir.join("source.db")).unwrap().export_phone_copy(&newer).unwrap();
        let newer = Store::open(&newer).unwrap();
        newer.keep_reminder_marks_from(&copy).unwrap();
        assert!(newer.reminders_to_send(due, 3).unwrap().is_empty(), "not announced a second time");
        assert!(newer.set_live_price_settings("alpha_vantage", Some("x")).is_err());
    }
}
