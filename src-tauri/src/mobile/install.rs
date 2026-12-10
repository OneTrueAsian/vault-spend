//! Keeping the computer's copy on the phone, as its own profile beside any the phone already has.
use crate::mobile::copy::Copy;
use crate::profiles;
use budget_core::protection::keyfile::{key_file_path_for, KeyFile};
use budget_core::store::{DatabaseKey, Store};
use std::path::{Path, PathBuf};

const PROFILE_ID: &str = "from-computer";
const NOT_SAVED: &str = "This phone couldn't save the copy. Check that it has free space, then try again.";

pub struct Installed {
    pub db_path: PathBuf,
    pub id: &'static str,
    /// The profile asks for its password before it opens.
    pub protected: bool,
}

/// Checks the copy in a side file first, so a copy that can't be used leaves the last one in place.
/// Nothing may be reading the previous copy while this runs.
pub fn install(config_path: &Path, live_db_path: &Path, copy: &Copy) -> Result<Installed, String> {
    let current = Store::open_in_memory()
        .and_then(|store| store.schema_user_version().map_err(Into::into))
        .map_err(|_| NOT_SAVED)?;
    if copy.schema_version > current {
        return Err("Your computer has a newer Vault Spend. Update the app on this phone, then try again.".into());
    }
    let folder = profiles::profiles_dir(config_path).join(PROFILE_ID);
    std::fs::create_dir_all(&folder).map_err(|_| NOT_SAVED)?;
    let db_path = folder.join("vaultspend.db");
    let incoming = folder.join("incoming.new");
    let key_path = key_file_path_for(&db_path);
    let incoming_key = folder.join("incoming-key.new");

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
        for leftover in ["-wal", "-shm", "-journal"] {
            let _ = std::fs::remove_file(folder.join(format!("vaultspend.db{leftover}")));
        }
        std::fs::rename(&incoming, &db_path).map_err(|_| NOT_SAVED)?;
        if protection.is_some() {
            std::fs::rename(&incoming_key, &key_path).map_err(|_| NOT_SAVED)?;
        } else {
            let _ = std::fs::remove_file(&key_path);
        }

        let name = format!("{} (from computer)", copy.profile_name);
        if profiles::list_profiles(config_path, live_db_path).iter().any(|p| p.id == PROFILE_ID) {
            profiles::set_profile_protection(config_path, live_db_path, PROFILE_ID, protection)?;
            // The old name is kept if the new one is already taken on this phone.
            let _ = profiles::rename_profile(config_path, live_db_path, PROFILE_ID, &name);
        } else {
            profiles::register_prepared_profile(config_path, live_db_path, PROFILE_ID, &name, &db_path, protection)?;
        }
        Ok(Installed {
            db_path: db_path.clone(),
            id: PROFILE_ID,
            protected: protection.is_some(),
        })
    })();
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
        let take = || install(&config, &own, &decode(&build(&source, "Home", &source_path).unwrap()).unwrap()).unwrap();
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

    #[test]
    fn a_copy_this_app_cannot_read_leaves_the_last_one_in_place() {
        let dir = folder("refused");
        let source_path = dir.join("computer/vaultspend.db");
        let source = Store::open(&source_path).unwrap();
        let (config, own) = (dir.join("phone/config.json"), dir.join("phone/vaultspend.db"));
        Store::open(&own).unwrap();
        let good = build(&source, "Home", &source_path).unwrap();
        let installed = install(&config, &own, &decode(&good).unwrap()).unwrap();
        let before = std::fs::read(&installed.db_path).unwrap();

        let mut newer = decode(&good).unwrap();
        newer.schema_version += 1;
        assert!(install(&config, &own, &newer).err().unwrap().contains("Update"));
        let mut broken = decode(&good).unwrap();
        broken.database = b"not a database".to_vec();
        assert!(install(&config, &own, &broken).is_err());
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
