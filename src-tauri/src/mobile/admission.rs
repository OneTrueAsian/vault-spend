//! What the computer remembers about copies that may send changes back. Kept outside the profile
//! database, so restoring or replacing that database can't bring old admissions back.
use crate::mobile::devices::random;
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
    sync::Mutex,
};

pub struct Admission {
    path: PathBuf,
    lock: Mutex<()>,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Saved {
    profiles: BTreeMap<String, Profile>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Profile {
    incarnation: String,
    db: PathBuf,
    copies: Vec<Copy>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Copy {
    device: String,
    copy: String,
    applied: u64,
}

const UNSAVED: &str = "Vault Spend couldn't update which phone copies it accepts. Check that your drive has free space, then try again.";

fn fresh(db: &Path) -> Result<Profile, String> {
    Ok(Profile {
        incarnation: random()?,
        db: db.to_path_buf(),
        copies: Vec::new(),
    })
}

impl Admission {
    pub fn new(path: PathBuf) -> Self {
        Self { path, lock: Mutex::new(()) }
    }
    /// A missing or unreadable file is read as empty: that only ends admissions, never grants one.
    fn read(&self) -> Saved {
        std::fs::read(&self.path)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default()
    }
    fn change<T>(&self, work: impl FnOnce(&mut Saved) -> Result<T, String>) -> Result<T, String> {
        let _guard = self.lock.lock().unwrap_or_else(|p| p.into_inner());
        let mut saved = self.read();
        let result = work(&mut saved)?;
        let bytes = serde_json::to_vec(&saved).map_err(|_| UNSAVED)?;
        budget_core::fsutil::write_atomic(&self.path, &bytes).map_err(|_| UNSAVED)?;
        Ok(result)
    }
    /// The profile's record, started again if the file is not the one it was made for.
    fn current<'a>(saved: &'a mut Saved, profile: &str, db: &Path) -> Result<&'a mut Profile, String> {
        if saved.profiles.get(profile).is_none_or(|p| p.db != db) {
            saved.profiles.insert(profile.into(), fresh(db)?);
        }
        saved.profiles.get_mut(profile).ok_or_else(|| UNSAVED.into())
    }
    #[cfg(test)]
    pub fn incarnation(&self, profile: &str, db: &Path) -> Result<String, String> {
        self.change(|saved| Ok(Self::current(saved, profile, db)?.incarnation.clone()))
    }
    /// Call before a restored or replaced database is put into use, and stop if it fails.
    pub fn rotate(&self, profile: &str, db: &Path) -> Result<(), String> {
        self.change(|saved| {
            saved.profiles.insert(profile.into(), fresh(db)?);
            Ok(())
        })
    }
    /// For a deleted profile.
    pub fn forget(&self, profile: &str) -> Result<(), String> {
        self.change(|saved| {
            saved.profiles.remove(profile);
            Ok(())
        })
    }
    /// The same data in a new place.
    pub fn moved(&self, profile: &str, old: &Path, new: &Path) -> Result<(), String> {
        self.change(|saved| {
            if let Some(record) = saved.profiles.get_mut(profile).filter(|p| p.db == old) {
                record.db = new.to_path_buf();
            }
            Ok(())
        })
    }
    pub fn reset(&self) -> Result<(), String> {
        self.change(|saved| {
            saved.profiles.clear();
            Ok(())
        })
    }
    /// Admits one new copy for a phone and returns the profile's incarnation. Only that copy and the
    /// one the phone says it still holds stay admitted.
    pub fn admit(&self, profile: &str, db: &Path, device: &str, copy: &str, held: Option<&str>) -> Result<String, String> {
        self.change(|saved| {
            let record = Self::current(saved, profile, db)?;
            record.copies.retain(|c| c.device != device || Some(c.copy.as_str()) == held);
            record.copies.push(Copy {
                device: device.into(),
                copy: copy.into(),
                applied: 0,
            });
            Ok(record.incarnation.clone())
        })
    }
    /// How far this copy had been applied, or `None` if it is not admitted under this incarnation.
    pub fn applied(&self, profile: &str, db: &Path, device: &str, copy: &str, incarnation: &str) -> Result<Option<u64>, String> {
        let _guard = self.lock.lock().unwrap_or_else(|p| p.into_inner());
        Ok(self
            .read()
            .profiles
            .get(profile)
            .filter(|p| p.db == db && p.incarnation == incarnation)
            .and_then(|p| p.copies.iter().find(|c| c.device == device && c.copy == copy))
            .map(|c| c.applied))
    }
    pub fn note_applied(&self, profile: &str, device: &str, copy: &str, sequence: u64) -> Result<(), String> {
        self.change(|saved| {
            let copies = saved.profiles.get_mut(profile).into_iter().flat_map(|p| p.copies.iter_mut());
            for record in copies.filter(|c| c.device == device && c.copy == copy) {
                record.applied = record.applied.max(sequence);
            }
            Ok(())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    pub(crate) fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("admission-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn an_admitted_copy_survives_a_restart_and_only_two_stay_admitted() {
        let dir = temp("restart");
        let (file, db) = (dir.join("sync.json"), dir.join("vaultspend.db"));
        let first = Admission::new(file.clone());
        let epoch = first.admit("main", &db, "phone", "copy-1", None).unwrap();
        first.note_applied("main", "phone", "copy-1", 3).unwrap();
        let reopened = Admission::new(file);
        assert_eq!(reopened.incarnation("main", &db).unwrap(), epoch);
        assert_eq!(reopened.applied("main", &db, "phone", "copy-1", &epoch).unwrap(), Some(3));
        reopened.admit("main", &db, "phone", "copy-2", Some("copy-1")).unwrap();
        reopened.admit("main", &db, "phone", "copy-3", Some("copy-1")).unwrap();
        assert_eq!(reopened.applied("main", &db, "phone", "copy-1", &epoch).unwrap(), Some(3));
        assert_eq!(reopened.applied("main", &db, "phone", "copy-2", &epoch).unwrap(), None, "never received");
        assert_eq!(reopened.applied("main", &db, "phone", "copy-3", &epoch).unwrap(), Some(0));
        assert_eq!(reopened.applied("main", &db, "other", "copy-3", &epoch).unwrap(), None);
    }

    #[test]
    fn restore_replacement_reset_and_damage_end_earlier_admissions() {
        let dir = temp("rotate");
        let (file, db) = (dir.join("sync.json"), dir.join("vaultspend.db"));
        let admission = Admission::new(file.clone());
        let gone = |epoch: &str, db: &Path| {
            assert_ne!(admission.incarnation("main", db).unwrap(), epoch);
            assert_eq!(admission.applied("main", db, "phone", "copy", epoch).unwrap(), None);
        };
        let admit = |db: &Path| admission.admit("main", db, "phone", "copy", None).unwrap();

        let epoch = admit(&db);
        admission.rotate("main", &db).unwrap();
        gone(&epoch, &db);
        let epoch = admit(&db);
        gone(&epoch, &dir.join("restored.db"));
        let epoch = admit(&db);
        admission.reset().unwrap();
        gone(&epoch, &db);
        let epoch = admit(&db);
        std::fs::write(&file, b"damaged").unwrap();
        gone(&epoch, &db);
    }

    #[test]
    fn a_move_keeps_admission_only_from_the_known_file() {
        let dir = temp("move");
        let db = dir.join("vaultspend.db");
        let admission = Admission::new(dir.join("sync.json"));
        let epoch = admission.admit("main", &db, "phone", "copy", None).unwrap();
        let moved = dir.join("moved.db");
        admission.moved("main", &db, &moved).unwrap();
        assert_eq!(admission.incarnation("main", &moved).unwrap(), epoch);
        admission.moved("main", &db, &dir.join("elsewhere.db")).unwrap();
        assert_ne!(admission.incarnation("main", &dir.join("elsewhere.db")).unwrap(), epoch);
    }

    #[test]
    fn a_rotation_that_cannot_be_saved_fails() {
        let dir = temp("blocked");
        std::fs::write(dir.join("not-a-folder"), b"x").unwrap();
        let admission = Admission::new(dir.join("not-a-folder/sync.json"));
        assert!(admission.rotate("main", &dir.join("vaultspend.db")).is_err());
    }
}
