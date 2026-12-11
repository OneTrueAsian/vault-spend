//! Keeping the computer's copy on the phone, as its own profile beside any the phone already has.
use crate::mobile::copy::Copy;
use crate::profiles;
use budget_core::protection::keyfile::{key_file_path_for, KeyFile};
use budget_core::store::{DatabaseKey, Store};
use std::path::{Path, PathBuf};

const PROFILE_ID: &str = "from-computer";
const NOT_SAVED: &str = "This phone couldn't save the copy. Check that it has free space, then try again.";

/// Present while the new copy is being put in place; the old one is then complete under "previous".
const SWAPPING: &str = "swapping";
/// Present while the installed copy can hold changes the computer hasn't had.
const EDITABLE: &str = "editable";

fn folder_of(config_path: &Path) -> PathBuf {
    profiles::profiles_dir(config_path).join(PROFILE_ID)
}

/// Where the copy from the computer is kept.
pub fn copy_path(config_path: &Path) -> PathBuf {
    folder_of(config_path).join("vaultspend.db")
}

/// iOS moves the app's data folder when it is updated, and the saved file paths with it.
pub fn follow_data_folder(config_path: &Path) -> Result<(), String> {
    let Some(data) = config_path.parent() else { return Ok(()) };
    let Some(name) = data.file_name() else { return Ok(()) };
    // A saved path keeps what follows the app's folder name, under wherever that folder is now.
    let moved = |saved: &str| -> Option<String> {
        let saved = Path::new(saved);
        if saved.starts_with(data) {
            return None;
        }
        let parts: Vec<_> = saved.components().collect();
        let at = parts.iter().rposition(|part| part.as_os_str() == name)?;
        let rest: PathBuf = parts[at + 1..].iter().collect();
        data.join(rest).to_str().map(str::to_owned)
    };
    for file in [config_path.to_path_buf(), data.join("profiles.json")] {
        // A file that is missing or damaged is left for the launch check to report.
        let Some(mut value) = std::fs::read(&file)
            .ok()
            .and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok())
        else {
            continue;
        };
        if rewrite_paths(&mut value, &moved) {
            let bytes = serde_json::to_vec_pretty(&value).map_err(|_| NOT_SAVED)?;
            budget_core::fsutil::write_atomic(&file, &bytes).map_err(|_| NOT_SAVED)?;
        }
    }
    Ok(())
}

fn rewrite_paths(value: &mut serde_json::Value, moved: &impl Fn(&str) -> Option<String>) -> bool {
    use serde_json::Value;
    let mut changed = false;
    match value {
        Value::Object(fields) => {
            for (key, field) in fields {
                if matches!(key.as_str(), "db_path" | "former_plaintext_path") {
                    if let Some(path) = field.as_str().and_then(moved) {
                        *field = Value::String(path);
                        changed = true;
                    }
                }
                changed |= rewrite_paths(field, moved);
            }
        }
        Value::Array(items) => {
            for item in items {
                changed |= rewrite_paths(item, moved);
            }
        }
        _ => {}
    }
    changed
}

/// The computer's data stays out of this phone's iCloud and device backups: the computer holds the
/// original, and a new copy is a sync away. The phone's own profiles are backed up as before.
#[cfg(any(target_os = "ios", target_os = "macos"))]
fn exclude_from_backups(folder: &Path) -> Result<(), String> {
    use objc2_foundation::{NSNumber, NSString, NSURLIsExcludedFromBackupKey, NSURL};
    const FAILED: &str = "Vault Spend couldn't keep your computer's data out of this phone's backups.";
    let path = NSString::from_str(folder.to_str().ok_or(FAILED)?);
    let url = NSURL::fileURLWithPath_isDirectory(&path, true);
    let yes = NSNumber::new_bool(true);
    // SAFETY: this key takes a boolean number, and the key is a constant the system provides.
    unsafe { url.setResourceValue_forKey_error(Some(&yes), NSURLIsExcludedFromBackupKey) }.map_err(|_| FAILED.into())
}
#[cfg(not(any(target_os = "ios", target_os = "macos")))]
fn exclude_from_backups(_folder: &Path) -> Result<(), String> {
    Ok(())
}

/// For a copy installed by an earlier version of the app.
pub fn keep_copy_private(config_path: &Path) -> Result<(), String> {
    let folder = folder_of(config_path);
    if folder.exists() {
        exclude_from_backups(&folder)?;
    }
    Ok(())
}

/// Puts back the copy a replacement was stopped in the middle of.
pub fn recover(config_path: &Path) -> Result<(), String> {
    let folder = folder_of(config_path);
    if !folder.join(SWAPPING).exists() {
        return Ok(());
    }
    let db_path = folder.join("vaultspend.db");
    for (old, live) in [("previous.db", db_path.clone()), ("previous-key", key_file_path_for(&db_path))] {
        let old = folder.join(old);
        if old.exists() {
            std::fs::rename(&old, &live).map_err(|_| NOT_SAVED)?;
        } else if live.exists() {
            std::fs::remove_file(&live).map_err(|_| NOT_SAVED)?;
        }
    }
    std::fs::remove_file(folder.join(SWAPPING)).map_err(|_| NOT_SAVED.into())
}

/// Refuses while the copy on the phone holds changes, or could and can't be checked.
pub fn nothing_waiting(db_path: &Path, open: Option<&Store>) -> Result<(), String> {
    const LOCKED: &str = "Unlock the copy from your computer first, so Vault Spend can check it has no changes waiting.";
    if !db_path.exists() {
        return Ok(());
    }
    // For a copy that isn't the open profile, which is the only one Sync now can send from.
    const ELSEWHERE: &str = "The copy from your computer has changes waiting. Open the profile marked \"(from computer)\", then tap Sync now.";
    let check = |store: &Store| store.ensure_no_pending_sync_changes().map_err(|e| e.to_string());
    if let Some(store) = open {
        return check(store);
    }
    let editable = db_path.with_file_name(EDITABLE).exists();
    if !key_file_path_for(db_path).exists() {
        if let Ok(store) = Store::open_with_key(db_path, DatabaseKey::Plaintext) {
            if let Ok(pending) = store.view_only_since() {
                return match pending {
                    Some(_) => Ok(()),
                    None => check(&store).map_err(|_| ELSEWHERE.into()),
                };
            }
        }
    }
    if editable {
        Err(LOCKED.into())
    } else {
        Ok(())
    }
}

pub struct Installed {
    pub db_path: PathBuf,
    // Read by the phone build only.
    #[cfg_attr(not(mobile), allow(dead_code))]
    pub id: &'static str,
    /// The profile asks for its password before it opens.
    pub protected: bool,
}

/// Checks the copy in a side file first, so a copy that can't be used leaves the last one in place.
/// Nothing may be writing to the previous copy while this runs. `open` is that copy, when it is the
/// profile the app has open.
pub fn install(config_path: &Path, live_db_path: &Path, copy: &Copy, open: Option<&Store>) -> Result<Installed, String> {
    let current = Store::open_in_memory()
        .and_then(|store| store.schema_user_version())
        .map_err(|_| NOT_SAVED)?;
    if copy.schema_version > current {
        return Err("Your computer has a newer Vault Spend. Update the app on this phone, then try again.".into());
    }
    recover(config_path)?;
    let folder = folder_of(config_path);
    std::fs::create_dir_all(&folder).map_err(|_| NOT_SAVED)?;
    // Before anything is written into it.
    exclude_from_backups(&folder)?;
    let db_path = folder.join("vaultspend.db");
    let incoming = folder.join("incoming.new");
    let key_path = key_file_path_for(&db_path);
    let incoming_key = folder.join("incoming-key.new");
    let previous = folder.join("previous.db");
    let previous_key = folder.join("previous-key");
    nothing_waiting(&db_path, open)?;

    let result = (|| {
        let unusable = |_| "The copy from your computer couldn't be opened. Try again.".to_string();
        std::fs::write(&incoming, &copy.database).map_err(|_| NOT_SAVED)?;
        let protection = match &copy.key_file {
            Some(bytes) => {
                std::fs::write(&incoming_key, bytes).map_err(|_| NOT_SAVED)?;
                let format = KeyFile::read(&incoming_key).map_err(|e| unusable(e.to_string()))?.format;
                Some(profiles::Protection::new(format))
            }
            None => {
                let new = Store::open_with_key(&incoming, DatabaseKey::Plaintext).map_err(|e| unusable(e.to_string()))?;
                if db_path.exists() && !key_path.exists() {
                    // Only spares a repeated notification, so a failure doesn't stop the update.
                    let _ = new.keep_reminder_marks_from(&db_path);
                }
                None
            }
        };
        // The old copy is set aside whole before anything of it is overwritten.
        for (live, aside) in [(&db_path, &previous), (&key_path, &previous_key)] {
            let _ = std::fs::remove_file(aside);
            if live.exists() {
                std::fs::copy(live, aside).map_err(|_| NOT_SAVED)?;
            }
        }
        if copy.editable {
            std::fs::write(folder.join(EDITABLE), b"").map_err(|_| NOT_SAVED)?;
        }
        std::fs::write(folder.join(SWAPPING), b"").map_err(|_| NOT_SAVED)?;
        for leftover in ["-wal", "-shm", "-journal"] {
            let _ = std::fs::remove_file(folder.join(format!("vaultspend.db{leftover}")));
        }
        std::fs::rename(&incoming, &db_path).map_err(|_| NOT_SAVED)?;
        if protection.is_some() {
            std::fs::rename(&incoming_key, &key_path).map_err(|_| NOT_SAVED)?;
        } else if key_path.exists() {
            std::fs::remove_file(&key_path).map_err(|_| NOT_SAVED)?;
        }

        let name = format!("{} (from computer)", copy.profile_name);
        if profiles::list_profiles(config_path, live_db_path).iter().any(|p| p.id == PROFILE_ID) {
            profiles::set_profile_protection(config_path, live_db_path, PROFILE_ID, protection)?;
            // The old name is kept if the new one is already taken on this phone.
            let _ = profiles::rename_profile(config_path, live_db_path, PROFILE_ID, &name);
        } else {
            profiles::register_prepared_profile(config_path, live_db_path, PROFILE_ID, &name, &db_path, protection)?;
        }
        std::fs::remove_file(folder.join(SWAPPING)).map_err(|_| NOT_SAVED)?;
        if !copy.editable {
            let _ = std::fs::remove_file(folder.join(EDITABLE));
        }
        Ok(Installed {
            db_path: db_path.clone(),
            id: PROFILE_ID,
            protected: protection.is_some(),
        })
    })();
    if result.is_err() {
        recover(config_path)?;
    }
    let _ = std::fs::remove_file(&previous);
    let _ = std::fs::remove_file(&previous_key);
    let _ = std::fs::remove_file(&incoming);
    let _ = std::fs::remove_file(&incoming_key);
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mobile::copy::{build, decode};
    use budget_core::store::{DatabaseKey, Store};

    fn folder(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("phone-install-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("computer")).unwrap();
        std::fs::create_dir_all(dir.join("phone")).unwrap();
        dir
    }

    #[test]
    fn a_copy_becomes_its_own_profile_and_the_next_one_replaces_it() {
        let dir = folder("replace");
        let source_path = dir.join("computer/vaultspend.db");
        let source = Store::open(&source_path).unwrap();
        let (config, own) = (dir.join("phone/config.json"), dir.join("phone/vaultspend.db"));
        Store::open(&own).unwrap();
        let bill = |name: &str| {
            source
                .create_recurring(name, None, "-10".parse().unwrap(), "monthly", "2026-12-20".parse().unwrap(), None)
                .unwrap()
        };
        let take = || {
            install(
                &config,
                &own,
                &decode(&build(&source, "Home", &source_path, None).unwrap()).unwrap(),
                None,
            )
            .unwrap()
        };
        let bills = |path: &std::path::Path| {
            Store::open_with_key(path, DatabaseKey::Plaintext)
                .unwrap()
                .list_recurring("2026-12-08".parse().unwrap())
                .unwrap()
                .len()
        };

        bill("Water");
        let first = take();
        assert!(!first.protected);
        assert_eq!(bills(&first.db_path), 1);
        bill("Rent");
        let second = take();
        assert_eq!(second.db_path, first.db_path);
        assert_eq!(bills(&second.db_path), 2);

        let profiles = crate::profiles::list_profiles(&config, &own);
        assert_eq!(
            profiles.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(),
            ["Default", "Home (from computer)"]
        );
        assert_eq!(bills(&own), 0, "the phone's own profile is untouched");
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn the_computers_copy_is_kept_out_of_the_phones_backups_and_its_own_data_is_not() {
        let dir = folder("backups");
        let source_path = dir.join("computer/vaultspend.db");
        let source = Store::open(&source_path).unwrap();
        let (config, own) = (dir.join("phone/config.json"), dir.join("phone/vaultspend.db"));
        Store::open(&own).unwrap();
        let excluded = |path: &std::path::Path| {
            let listed = std::process::Command::new("xattr").arg(path).output().unwrap();
            String::from_utf8_lossy(&listed.stdout).contains("com.apple.metadata:com_apple_backup_excludeItem")
        };

        let copy = decode(&build(&source, "Home", &source_path, None).unwrap()).unwrap();
        let installed = install(&config, &own, &copy, None).unwrap();

        let theirs = installed.db_path.parent().unwrap();
        assert!(excluded(theirs));
        assert!(!excluded(own.parent().unwrap()), "the phone's own profile is still backed up");

        // A copy installed before this was done is dealt with when the app starts.
        std::process::Command::new("xattr").arg("-c").arg(theirs).output().unwrap();
        assert!(!excluded(theirs));
        keep_copy_private(&config).unwrap();
        assert!(excluded(theirs));
    }

    #[test]
    fn saved_paths_follow_the_app_when_an_update_moves_its_folder() {
        let dir = folder("moved");
        let data = |container: &str| dir.join(container).join("Library/Application Support/com.example.app");
        let (old, new) = (data("old"), data("new"));
        std::fs::create_dir_all(&old).unwrap();
        let source_path = dir.join("computer/vaultspend.db");
        let source = Store::open(&source_path).unwrap();
        let (config, own) = (old.join("config.json"), old.join("vaultspend.db"));
        Store::open(&own).unwrap();
        let installed = install(
            &config,
            &own,
            &decode(&build(&source, "Home", &source_path, None).unwrap()).unwrap(),
            None,
        )
        .unwrap();
        crate::config::write_db_location_config(&config, &installed.db_path).unwrap();
        std::fs::create_dir_all(new.parent().unwrap()).unwrap();
        std::fs::rename(&old, &new).unwrap();

        let config = new.join("config.json");
        follow_data_folder(&config).unwrap();
        let live = copy_path(&config);
        let saved: serde_json::Value = serde_json::from_slice(&std::fs::read(&config).unwrap()).unwrap();
        assert_eq!(saved["db_path"].as_str().unwrap(), live.to_str().unwrap());
        let profiles = crate::profiles::list_profiles(&config, &live);
        assert_eq!(profiles.len(), 2);
        assert!(
            profiles.iter().all(|p| p.db_path.starts_with(&new) && p.db_path.exists()),
            "{:?}",
            profiles.iter().map(|p| &p.db_path).collect::<Vec<_>>()
        );
        assert!(profiles.iter().any(|p| p.is_active && p.id == PROFILE_ID));
        let again = std::fs::read(new.join("profiles.json")).unwrap();
        follow_data_folder(&config).unwrap();
        assert_eq!(std::fs::read(new.join("profiles.json")).unwrap(), again);
    }

    #[test]
    fn a_copy_with_changes_still_waiting_is_not_replaced() {
        let pair = crate::mobile::sync::tests::Pair::new("replace-pending");
        let (config, own) = (pair.dir.join("config.json"), pair.dir.join("own.db"));
        Store::open(&own).unwrap();
        let mut copy = decode(&build(&pair.mac, "Home", &pair.db, None).unwrap()).unwrap();
        let identity = pair.phone.issued_sync_scope().unwrap().unwrap().identity;
        let editable = pair.dir.join("editable.db");
        let scope = pair.mac.export_sync_copy(&editable, identity, true).unwrap();
        copy.database = std::fs::read(&editable).unwrap();
        copy.editable = true;
        let installed = install(&config, &own, &copy, None).unwrap();
        let phone = Store::open(&installed.db_path).unwrap();
        let account = phone.find_account_by_name("Practice Checking").unwrap().unwrap();
        let action = budget_core::store::sync::TransactionAction::Create {
            account,
            draft: budget_core::store::sync::TransactionDraft::new("2026-12-09", "Coffee Shop", "-4.50"),
        };
        phone
            .record_sync_transaction(&scope, "waiting", action, "2026-12-09T12:00:00".parse().unwrap())
            .unwrap();
        drop(phone);
        let before = std::fs::read(&installed.db_path).unwrap();
        // The copy isn't the open profile here, so the person has to be told which one to open.
        let said = install(&config, &own, &copy, None).err().unwrap();
        for part in ["waiting", "(from computer)", "Sync now"] {
            assert!(said.contains(part), "{said}");
        }
        assert_eq!(std::fs::read(&installed.db_path).unwrap(), before);
        // A locked protected copy can't be checked, so it is left alone.
        std::fs::write(&installed.db_path, b"unreadable without the password").unwrap();
        assert!(install(&config, &own, &copy, None).err().unwrap().contains("Unlock"));
    }

    #[test]
    fn a_replacement_stopped_half_way_puts_the_old_copy_back() {
        let dir = folder("interrupted");
        let source_path = dir.join("computer/vaultspend.db");
        let source = Store::open(&source_path).unwrap();
        let (config, own) = (dir.join("phone/config.json"), dir.join("phone/vaultspend.db"));
        Store::open(&own).unwrap();
        let installed = install(
            &config,
            &own,
            &decode(&build(&source, "Home", &source_path, None).unwrap()).unwrap(),
            None,
        )
        .unwrap();
        let before = std::fs::read(&installed.db_path).unwrap();
        let folder = installed.db_path.parent().unwrap();
        std::fs::write(folder.join(SWAPPING), b"").unwrap();
        std::fs::rename(&installed.db_path, folder.join("previous.db")).unwrap();
        std::fs::write(&installed.db_path, b"half a new copy").unwrap();
        std::fs::write(key_file_path_for(&installed.db_path), b"new key").unwrap();
        recover(&config).unwrap();
        assert_eq!(std::fs::read(&installed.db_path).unwrap(), before);
        assert!(!key_file_path_for(&installed.db_path).exists());
        assert!(!folder.join(SWAPPING).exists());
    }

    #[test]
    fn a_copy_this_app_cannot_read_leaves_the_last_one_in_place() {
        let dir = folder("refused");
        let source_path = dir.join("computer/vaultspend.db");
        let source = Store::open(&source_path).unwrap();
        let (config, own) = (dir.join("phone/config.json"), dir.join("phone/vaultspend.db"));
        Store::open(&own).unwrap();
        let good = build(&source, "Home", &source_path, None).unwrap();
        let installed = install(&config, &own, &decode(&good).unwrap(), None).unwrap();
        let before = std::fs::read(&installed.db_path).unwrap();

        let mut newer = decode(&good).unwrap();
        newer.schema_version += 1;
        assert!(install(&config, &own, &newer, None).err().unwrap().contains("Update"));
        let mut broken = decode(&good).unwrap();
        broken.database = b"not a database".to_vec();
        assert!(install(&config, &own, &broken, None).is_err());
        assert_eq!(std::fs::read(&installed.db_path).unwrap(), before);
        assert_eq!(
            std::fs::read_dir(installed.db_path.parent().unwrap())
                .unwrap()
                .filter(|f| f.as_ref().unwrap().path().extension().is_some_and(|e| e == "new"))
                .count(),
            0
        );
    }
}
