//! What a conversion to password protection leaves behind: the original plaintext database, its
//! plaintext backups, and (if the person separately agrees) any mirrored copies of them. Read-only
//! listing plus an explicit, bounded delete — never a general file-delete endpoint.
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct LeftoverEntry {
    pub path: String,
    pub kind: LeftoverKind,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LeftoverKind {
    OriginalDatabase,
    PlaintextBackup,
    MirroredPlaintextBackup,
}

/// Every leftover a conversion to password protection may have left behind for `source_db_path`
/// (the plaintext file the profile used to live at): the original database itself if it still
/// exists, its own plaintext backups, and — if a second backup folder is configured — that folder's
/// plaintext backups too.
#[cfg(test)]
pub fn list_leftovers(source_db_path: &Path, mirror_dir: Option<&Path>) -> Result<Vec<LeftoverEntry>, String> {
    list_for(&Origins {
        former: source_db_path.to_path_buf(),
        mirror: mirror_dir.map(Path::to_path_buf),
        ..Default::default()
    })
}

/// The former data file, the files recorded before it, their plaintext backups, and the second folder.
/// Files are only ever found by a recorded path or as one of our own backups: a data file is never guessed
/// at by its name, since a removed profile's file stays on disk.
pub fn list_for(origins: &Origins) -> Result<Vec<LeftoverEntry>, String> {
    let source_db_path = origins.former.as_path();
    let mirror_dir = origins.mirror.as_deref();
    let mut out = Vec::new();
    if let Some(entry) = plaintext_entry(source_db_path, LeftoverKind::OriginalDatabase)? {
        out.push(entry);
    }
    let plaintext_backups_dir = crate::backups::backups_dir_for(source_db_path, false);
    collect_plaintext_dbs(&plaintext_backups_dir, LeftoverKind::PlaintextBackup, false, true, &mut out)?;
    let mut own_folders = vec![plaintext_backups_dir];
    for earlier in &origins.earlier {
        if let Some(entry) = plaintext_entry(earlier, LeftoverKind::OriginalDatabase)? {
            out.push(entry);
        }
        let backups_dir = crate::backups::backups_dir_for(earlier, false);
        // A folder another profile now keeps its data in holds that profile's backups.
        let theirs = origins.others.iter().any(|other| same_folder(other.parent(), earlier.parent()));
        if !theirs && !own_folders.iter().any(|folder| same_folder(Some(folder), Some(&backups_dir))) {
            collect_plaintext_dbs(&backups_dir, LeftoverKind::PlaintextBackup, false, true, &mut out)?;
        }
        own_folders.push(backups_dir);
    }
    if let Some(mirror_dir) = mirror_dir {
        let mut copies = Vec::new();
        collect_plaintext_dbs(mirror_dir, LeftoverKind::MirroredPlaintextBackup, true, true, &mut copies)?;
        let ours: Vec<String> = own_folders.iter().map(|folder| crate::backups::second_copy_name(folder, ".db")).collect();
        copies.retain(|copy| {
            let name = Path::new(&copy.path).file_name().and_then(|n| n.to_str()).unwrap_or_default();
            !names_its_data_folder(name) || ours.iter().any(|suffix| name.ends_with(suffix))
        });
        out.append(&mut copies);
    }
    let mut seen = std::collections::HashSet::new();
    out.retain(|entry| {
        let path = Path::new(&entry.path);
        !origins.others.iter().any(|other| same_folder(Some(other), Some(path))) && seen.insert(entry.path.clone())
    });
    Ok(out)
}

/// Everywhere one profile's readable copies may be.
#[derive(Debug, Default, Clone)]
pub struct Origins {
    /// The readable file that turning protection on replaced.
    pub former: PathBuf,
    /// Data files this profile used before that.
    pub earlier: Vec<PathBuf>,
    /// The data files other profiles use now, which are never listed.
    pub others: Vec<PathBuf>,
    pub mirror: Option<PathBuf>,
}

fn same_folder(a: Option<&Path>, b: Option<&Path>) -> bool {
    match (a, b) {
        (Some(a), Some(b)) => a == b || std::fs::canonicalize(a).is_ok_and(|a| std::fs::canonicalize(b).is_ok_and(|b| a == b)),
        _ => false,
    }
}

/// Whether a second-folder copy's name says which data folder it came from (`.from-1a2b3c4d.db`).
/// Older copies don't, so they stay offered as they were before.
fn names_its_data_folder(name: &str) -> bool {
    name.rsplit_once(".from-")
        .and_then(|(_, rest)| rest.strip_suffix(".db"))
        .is_some_and(|tag| tag.len() == 8 && tag.bytes().all(|b| b.is_ascii_hexdigit()))
}

/// `None` for a profile that was never converted, which has nothing readable left behind.
pub fn origins_for(
    config_path: &Path,
    live_db_path: &Path,
    profile_id: &str,
    settings: &crate::device_settings::DeviceSettings,
) -> Result<Option<Origins>, String> {
    let Some(former) = crate::profiles::former_plaintext_path_for(config_path, live_db_path, profile_id)? else {
        return Ok(None);
    };
    let mirror = settings.backup_mirror_dir(profile_id).map(PathBuf::from);
    let earlier = settings
        .earlier_data_files
        .get(profile_id)
        .map(|paths| paths.iter().map(PathBuf::from).filter(|path| path != &former).collect())
        .unwrap_or_default();
    let others = crate::profiles::registered_profiles_strict(config_path)
        .map_err(|problem| format!("Couldn't check the profile registry: {}", problem.reason))?
        .into_iter()
        .filter(|profile| profile.id != profile_id)
        .map(|profile| profile.db_path)
        .collect();
    Ok(Some(Origins { former, earlier, others, mirror }))
}

fn discovery_error(path: &Path, error: std::io::Error) -> String {
    format!("Couldn't check plaintext copies at {}: {error}", path.display())
}

fn collect_plaintext_dbs(dir: &Path, kind: LeftoverKind, required: bool, include_restore: bool, out: &mut Vec<LeftoverEntry>) -> Result<(), String> {
    let read_dir = match std::fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) if !required && error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(discovery_error(dir, error)),
    };
    for item in read_dir {
        let item = item.map_err(|error| discovery_error(dir, error))?;
        let path = item.path();
        // Only descend into a real, explicitly marked app-owned restore directory, one level.
        // Never traverse arbitrary subfolders or links in a user-selected backup location.
        if include_restore
            && item.file_name().to_str().is_some_and(|name| name.starts_with(".historical-restore-"))
            && item.file_type().map_err(|error| discovery_error(&path, error))?.is_dir()
            && std::fs::read(path.join(".vaultspend-restore-owner")).is_ok_and(|bytes| bytes == b"historical-restore-v1")
        {
            if let Some(entry) = plaintext_entry(&path.join("source.db"), kind)? {
                out.push(entry);
            }
            let nested = path.join("backups");
            if std::fs::symlink_metadata(&nested).is_ok_and(|m| m.file_type().is_dir()) {
                collect_plaintext_dbs(&nested, kind, false, false, out)?;
            }
        }
        // Named like one of our own backups, not just "any .db file here" — a mirror/second-backup
        // folder is a shared, user-chosen location, and nothing stops another profile (or another
        // program entirely) from also using it. `mirror_backup` already applies this same "only
        // files named like ours" rule when writing there; listing (and, through it, deletion) must
        // apply it too.
        // A half-written copy an interrupted background copy left behind is ours too, and just as readable.
        let name_matches = path
            .file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|n| crate::backups::is_our_backup_filename(n) || crate::backups::is_our_staging_filename(n));
        if name_matches {
            if let Some(entry) = plaintext_entry(&path, kind)? {
                out.push(entry);
            }
        }
    }
    Ok(())
}

/// Never offer directories/symlinks, keyed pairs or non-plaintext headers.
/// Inspection failures are unknown inventory, not proof that no copies exist.
fn plaintext_entry(path: &Path, kind: LeftoverKind) -> Result<Option<LeftoverEntry>, String> {
    let metadata = match std::fs::symlink_metadata(path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(discovery_error(path, error)),
    };
    if !metadata.file_type().is_file() {
        return Ok(None);
    }
    let key = budget_core::protection::keyfile::key_file_path_for(path);
    match std::fs::symlink_metadata(&key) {
        Ok(_) => return Ok(None),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(discovery_error(&key, error)),
    }
    if budget_core::store::file_looks_encrypted(path).map_err(|error| discovery_error(path, error))? {
        return Ok(None);
    }
    Ok(Some(LeftoverEntry {
        path: path.display().to_string(),
        kind,
        size_bytes: metadata.len(),
    }))
}

/// Deletes exactly the given paths. Refuses (without erroring the whole call) anything that is not
/// a plain file, that matches `live_db_path` (the one thing this must never delete regardless of
/// what a caller passes), or that isn't in a freshly re-derived `list_leftovers(source_db_path,
/// mirror_dir)` — never trusting the caller's own list of paths at face value, since the frontend
/// only round-trips whatever `list_protection_leftovers` last returned it, and a second backup
/// folder can be shared with another profile (or another program). Returns the paths that could not
/// be deleted, for the UI to report.
#[cfg(test)]
pub fn delete_leftovers(paths: &[String], source_db_path: &Path, mirror_dir: Option<&Path>, live_db_path: &Path) -> Result<Vec<String>, String> {
    let origins = Origins {
        former: source_db_path.to_path_buf(),
        mirror: mirror_dir.map(Path::to_path_buf),
        ..Default::default()
    };
    delete_for(paths, &origins, live_db_path)
}

pub fn delete_for(paths: &[String], origins: &Origins, live_db_path: &Path) -> Result<Vec<String>, String> {
    let authoritative: std::collections::HashSet<String> = list_for(origins)?.into_iter().map(|e| e.path).collect();
    let live_canonical = std::fs::canonicalize(live_db_path).ok();
    let mut failed = Vec::new();
    for raw in paths {
        let path = PathBuf::from(raw);
        let is_live = path == live_db_path
            || live_canonical
                .as_ref()
                .is_some_and(|live| std::fs::canonicalize(&path).ok().as_ref() == Some(live));
        if !authoritative.contains(raw)
            || is_live
            || !matches!(plaintext_entry(&path, LeftoverKind::OriginalDatabase), Ok(Some(_)))
            || std::fs::remove_file(&path).is_err()
        {
            failed.push(raw.clone());
        }
    }
    Ok(failed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::backups;

    #[test]
    fn interrupted_upgrade_restore_copies_are_visible_and_explicitly_removable() {
        let dir = temp_dir("interrupted-upgrade-restore");
        let source = dir.join("vaultspend.db");
        let staging = dir.join("backups/.historical-restore-123-456");
        std::fs::create_dir_all(staging.join("backups")).unwrap();
        std::fs::write(staging.join(".vaultspend-restore-owner"), b"historical-restore-v1").unwrap();
        let working = staging.join("source.db");
        let nested = staging.join("backups/pre-historical-moves-20261029-120000.db");
        let unrelated = staging.join("private.db");
        for path in [&working, &nested, &unrelated] {
            std::fs::write(path, b"SQLite format 3\0plain").unwrap();
        }
        let unowned = dir.join("backups/.historical-restore-unowned");
        std::fs::create_dir_all(&unowned).unwrap();
        std::fs::write(unowned.join("source.db"), b"SQLite format 3\0plain").unwrap();
        let listed = list_leftovers(&source, None).unwrap();
        let paths: Vec<_> = listed.iter().map(|entry| entry.path.clone()).collect();
        assert_eq!(paths.len(), 2);
        for expected in [&working, &nested] {
            assert!(paths
                .iter()
                .any(|path| std::fs::canonicalize(path).unwrap() == std::fs::canonicalize(expected).unwrap()));
        }
        assert!(delete_leftovers(&paths, &source, None, &dir.join("live-protected.db"))
            .unwrap()
            .is_empty());
        assert!(!working.exists() && !nested.exists());
        assert!(unrelated.exists() && unowned.join("source.db").exists());
    }

    fn plain(path: &Path) -> PathBuf {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, b"SQLite format 3\0plain").unwrap();
        path.to_path_buf()
    }

    fn listed(origins: &Origins) -> Vec<PathBuf> {
        let mut paths: Vec<_> = list_for(origins).unwrap().into_iter().map(|e| std::fs::canonicalize(e.path).unwrap()).collect();
        paths.sort();
        paths
    }

    fn sorted(paths: &[&PathBuf]) -> Vec<PathBuf> {
        let mut paths: Vec<_> = paths.iter().map(|p| std::fs::canonicalize(p).unwrap()).collect();
        paths.sort();
        paths
    }

    #[test]
    fn files_left_by_two_restores_are_listed_and_deleted_and_nothing_unrecorded_is() {
        let dir = temp_dir("restores");
        let first = plain(&dir.join("vaultspend.db"));
        let second = plain(&dir.join("vaultspend-restored-20260901-090000.db"));
        let former = plain(&dir.join("vaultspend-restored-20260902-090000.db"));
        let unrecorded = plain(&dir.join("vaultspend-restored-20260801-090000.db"));
        let backup = plain(&dir.join("backups/vaultspend-20260901-080000.db"));
        let origins = Origins { former: former.clone(), earlier: vec![first.clone(), second.clone()], ..Default::default() };

        assert_eq!(listed(&origins), sorted(&[&first, &second, &former, &backup]));
        let paths: Vec<_> = list_for(&origins).unwrap().into_iter().map(|e| e.path).collect();
        assert!(delete_for(&paths, &origins, &dir.join("vaultspend-protected.db")).unwrap().is_empty());
        assert!(!first.exists() && !second.exists() && !former.exists() && !backup.exists());
        assert!(unrecorded.exists());
    }

    #[test]
    fn the_folder_a_profile_was_moved_from_is_cleared_with_its_backups() {
        let dir = temp_dir("moved");
        let old = plain(&dir.join("old/vaultspend.db"));
        let old_backup = plain(&dir.join("old/backups/vaultspend-20260901-080000.db"));
        let former = plain(&dir.join("new/vaultspend.db"));
        let origins = Origins { former: former.clone(), earlier: vec![old.clone()], ..Default::default() };

        assert_eq!(listed(&origins), sorted(&[&old, &old_backup, &former]));
    }

    #[test]
    fn a_data_file_that_is_recorded_as_left_behind_but_in_use_again_is_never_deleted() {
        let dir = temp_dir("moved-back");
        let former = plain(&dir.join("new/vaultspend.db"));
        let live = dir.join("old/vaultspend.db");
        std::fs::create_dir_all(live.parent().unwrap()).unwrap();
        std::fs::write(&live, b"protected bytes").unwrap();
        let origins = Origins { former: former.clone(), earlier: vec![live.clone()], ..Default::default() };

        assert_eq!(listed(&origins), sorted(&[&former]));
        let asked = vec![live.display().to_string()];
        assert_eq!(delete_for(&asked, &origins, &live).unwrap(), asked);
        // Even a live file that reads as unprotected is refused.
        std::fs::write(&live, b"SQLite format 3\0plain").unwrap();
        assert_eq!(delete_for(&asked, &origins, &live).unwrap(), asked);
        assert!(live.exists());
    }

    #[test]
    fn a_recorded_file_that_another_profile_now_uses_is_left_alone() {
        let dir = temp_dir("reused");
        let theirs = plain(&dir.join("old/vaultspend.db"));
        let their_backup = plain(&dir.join("old/backups/vaultspend-20260901-080000.db"));
        let former = plain(&dir.join("new/vaultspend.db"));
        let origins = Origins { former: former.clone(), earlier: vec![theirs.clone()], others: vec![theirs.clone()], mirror: None };

        assert_eq!(listed(&origins), sorted(&[&former]));
        let asked = vec![theirs.display().to_string(), their_backup.display().to_string()];
        assert_eq!(delete_for(&asked, &origins, &dir.join("live.db")).unwrap(), asked);
        assert!(theirs.exists() && their_backup.exists());
    }

    #[test]
    fn a_shared_second_folder_offers_only_this_profiles_copies_and_the_unmarked_ones() {
        let dir = temp_dir("shared-tags");
        let former = plain(&dir.join("mine/vaultspend.db"));
        let other = dir.join("theirs/vaultspend.db");
        let mirror = dir.join("mirror");
        let name = "vaultspend-20260901-080000.db";
        let mine = plain(&mirror.join(backups::second_copy_name(&backups::backups_dir_for(&former, false), name)));
        let theirs = plain(&mirror.join(backups::second_copy_name(&backups::backups_dir_for(&other, false), name)));
        let unmarked = plain(&mirror.join("vaultspend-20260801-080000.db"));
        let origins = Origins { former: former.clone(), mirror: Some(mirror), ..Default::default() };

        assert_eq!(listed(&origins), sorted(&[&former, &mine, &unmarked]));
        assert!(theirs.exists());
    }

    #[test]
    fn a_file_replaced_before_protection_is_remembered_with_or_without_a_profile_list() {
        for with_list in [false, true] {
            let dir = temp_dir(if with_list { "remember-listed" } else { "remember-unlisted" });
            let config = dir.join("config.json");
            let replaced = plain(&dir.join("vaultspend.db"));
            let live = plain(&dir.join("vaultspend-restored-20260901-090000.db"));
            if with_list {
                crate::profiles::ensure_registry(&config, &live).unwrap();
            }
            let mut settings = crate::device_settings::DeviceSettings::default();
            settings.note_earlier_data_file("default", &replaced);
            crate::profiles::commit_protection_conversion(&config, &live, "default", &dir.join("vaultspend-protected.db"), crate::profiles::Protection::new(1)).unwrap();

            let origins = origins_for(&config, &dir.join("vaultspend-protected.db"), "default", &settings).unwrap().unwrap();
            assert_eq!(listed(&origins), sorted(&[&replaced, &live]), "with a profile list: {with_list}");
        }
    }

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("vaultspend-leftovers-test-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn the_original_database_and_its_plaintext_backups_are_listed() {
        let dir = temp_dir("basic");
        let db_path = dir.join("vaultspend.db");
        let store = budget_core::store::Store::open(&db_path).unwrap();
        let backups_dir = backups::backups_dir_for(&db_path, false);
        backups::create_backup(
            &store,
            &db_path,
            &backups_dir,
            None,
            chrono::NaiveDate::from_ymd_opt(2026, 9, 21).unwrap().and_hms_opt(9, 0, 0).unwrap(),
        )
        .unwrap();

        let leftovers = list_leftovers(&db_path, None).unwrap();

        assert!(leftovers
            .iter()
            .any(|l| l.kind == LeftoverKind::OriginalDatabase && l.path == db_path.display().to_string()));
        assert!(leftovers.iter().any(|l| l.kind == LeftoverKind::PlaintextBackup));
    }

    #[test]
    fn a_missing_original_is_simply_not_listed_rather_than_an_error() {
        let dir = temp_dir("gone");

        let leftovers = list_leftovers(&dir.join("vaultspend.db"), None).unwrap();

        assert!(!leftovers.iter().any(|l| l.kind == LeftoverKind::OriginalDatabase));
    }

    #[test]
    fn a_named_mirror_folder_lists_its_plaintext_backups_but_not_an_encrypted_one() {
        let dir = temp_dir("mirror");
        let mirror = dir.join("mirror");
        std::fs::create_dir_all(&mirror).unwrap();
        std::fs::write(mirror.join("vaultspend-20260918-090000.db"), b"SQLite format 3\0plain").unwrap();
        std::fs::write(mirror.join("vaultspend-20260919-090000.db"), b"enc").unwrap();
        std::fs::write(
            budget_core::protection::keyfile::key_file_path_for(&mirror.join("vaultspend-20260919-090000.db")),
            b"{}",
        )
        .unwrap();

        let leftovers = list_leftovers(&dir.join("vaultspend.db"), Some(&mirror)).unwrap();

        assert!(leftovers
            .iter()
            .any(|l| l.path.ends_with("vaultspend-20260918-090000.db") && l.kind == LeftoverKind::MirroredPlaintextBackup));
        assert!(
            !leftovers.iter().any(|l| l.path.ends_with("vaultspend-20260919-090000.db")),
            "a file with a key file beside it is not a plaintext leftover"
        );
    }

    #[test]
    fn an_abandoned_partial_copy_in_either_backup_folder_is_listed_and_can_be_deleted() {
        let dir = temp_dir("partial-copy");
        let db_path = dir.join("vaultspend.db");
        let mirror = dir.join("mirror");
        let local = backups::backups_dir_for(&db_path, false);
        std::fs::create_dir_all(&mirror).unwrap();
        std::fs::create_dir_all(&local).unwrap();
        let partial_name = ".vaultspend-backup-4000000-111-0.partial";
        for folder in [&mirror, &local] {
            std::fs::write(folder.join(partial_name), b"SQLite format 3\0plain").unwrap();
        }
        std::fs::write(mirror.join("holiday.partial"), b"SQLite format 3\0not ours").unwrap();

        let leftovers = list_leftovers(&db_path, Some(&mirror)).unwrap();

        assert!(leftovers
            .iter()
            .any(|l| l.path.ends_with(partial_name) && l.kind == LeftoverKind::MirroredPlaintextBackup));
        assert!(leftovers
            .iter()
            .any(|l| l.path.ends_with(partial_name) && l.kind == LeftoverKind::PlaintextBackup));
        assert!(!leftovers.iter().any(|l| l.path.ends_with("holiday.partial")));

        let paths: Vec<_> = leftovers.iter().map(|l| l.path.clone()).collect();
        assert!(delete_leftovers(&paths, &db_path, Some(&mirror), &dir.join("live-protected.db"))
            .unwrap()
            .is_empty());
        assert!(!mirror.join(partial_name).exists() && !local.join(partial_name).exists());
        assert!(mirror.join("holiday.partial").exists());
    }

    #[test]
    fn a_shared_mirror_folder_never_lists_another_profiles_plaintext_backup() {
        // Nothing stops two profiles from pointing their second backup location at the same folder
        // (a shared OneDrive/Dropbox root, say). `mirror_backup` itself is already careful to touch
        // "only files named like ours"; leftovers listing (and, through it, deletion) must be too —
        // a `.db` without a key file beside it is not necessarily THIS profile's plaintext backup.
        let dir = temp_dir("shared-mirror");
        let mirror = dir.join("mirror");
        std::fs::create_dir_all(&mirror).unwrap();
        std::fs::write(mirror.join("vaultspend-20260918-090000.db"), b"SQLite format 3\0ours").unwrap();
        std::fs::write(mirror.join("some-other-app-export.db"), b"not ours").unwrap();
        std::fs::write(mirror.join("holiday-photos.zip"), b"definitely not ours").unwrap();

        let leftovers = list_leftovers(&dir.join("vaultspend.db"), Some(&mirror)).unwrap();

        assert!(leftovers.iter().any(|l| l.path.ends_with("vaultspend-20260918-090000.db")));
        assert!(
            !leftovers.iter().any(|l| l.path.ends_with("some-other-app-export.db")),
            "a .db that isn't shaped like one of our own backups must never be offered for deletion"
        );
    }

    #[test]
    fn deleting_removes_exactly_the_named_files_and_refuses_a_directory_or_the_live_database() {
        let dir = temp_dir("delete");
        let source_db_path = dir.join("vaultspend.db");
        std::fs::write(&source_db_path, b"SQLite format 3\0the original plaintext database").unwrap();
        let plaintext_backups_dir = backups::backups_dir_for(&source_db_path, false);
        std::fs::create_dir_all(&plaintext_backups_dir).unwrap();
        let leftover = plaintext_backups_dir.join("vaultspend-20260918-090000.db");
        std::fs::write(&leftover, b"SQLite format 3\0stuff").unwrap();
        let live = dir.join("vaultspend-protected.db");
        std::fs::write(&live, b"live").unwrap();

        let failed = delete_leftovers(
            &[
                leftover.display().to_string(),
                plaintext_backups_dir.display().to_string(),
                live.display().to_string(),
            ],
            &source_db_path,
            None,
            &live,
        )
        .unwrap();

        assert!(!leftover.exists());
        assert!(plaintext_backups_dir.exists(), "a directory is refused, not recursed into");
        assert!(live.exists(), "the live database is refused even if named");
        assert_eq!(failed, vec![plaintext_backups_dir.display().to_string(), live.display().to_string()]);
    }

    #[test]
    fn deleting_refuses_a_path_that_is_not_in_a_freshly_re_derived_leftovers_list() {
        // Never trusts the caller's own path list at face value — even a caller that (correctly or
        // not) names a file this profile's own original database/backup folder don't currently
        // contain must be refused, not deleted just because it was asked for.
        let dir = temp_dir("delete-unlisted");
        let source_db_path = dir.join("vaultspend.db");
        let live = dir.join("vaultspend-protected.db");
        let unlisted = dir.join("vaultspend-20260101-000000.db");
        std::fs::write(&unlisted, b"not a known leftover").unwrap();

        let failed = delete_leftovers(&[unlisted.display().to_string()], &source_db_path, None, &live).unwrap();

        assert!(unlisted.exists(), "a path outside the freshly re-derived list must never be deleted");
        assert_eq!(failed, vec![unlisted.display().to_string()]);
    }

    #[test]
    fn unavailable_configured_mirror_fails_closed_before_any_deletion() {
        let dir = temp_dir("missing-configured-mirror");
        let source = dir.join("vaultspend.db");
        std::fs::write(&source, b"SQLite format 3\0plaintext fixture").unwrap();
        let missing = dir.join("unavailable-mirror");
        let result = delete_leftovers(&[source.display().to_string()], &source, Some(&missing), &dir.join("live.db"));
        assert!(result.is_err(), "an unavailable mirror is unknown inventory, not an empty folder");
        assert!(source.exists(), "unknown discovery must not start deletion");
    }

    #[test]
    fn an_original_with_a_key_file_is_not_offered_or_deleted() {
        let dir = temp_dir("original-key-pair");
        let source = dir.join("vaultspend.db");
        std::fs::write(&source, b"SQLite format 3\0protected-pair fixture").unwrap();
        let key = budget_core::protection::keyfile::key_file_path_for(&source);
        std::fs::write(&key, b"key fixture").unwrap();
        let failed = delete_leftovers(&[source.display().to_string()], &source, None, &dir.join("live.db")).unwrap();
        assert_eq!(failed, vec![source.display().to_string()]);
        assert!(source.exists());
        assert!(key.exists());
    }

    #[test]
    fn inspection_errors_are_not_an_empty_inventory() {
        let dir = temp_dir("mirror-not-a-directory");
        let mirror = dir.join("mirror");
        std::fs::write(&mirror, b"not a folder").unwrap();
        assert!(list_leftovers(&dir.join("missing.db"), Some(&mirror)).is_err());
        assert!(list_leftovers(&dir.join("missing.db"), None).unwrap().is_empty());
    }

    #[test]
    fn gaining_a_key_after_listing_refuses_a_stale_requested_path() {
        let dir = temp_dir("key-after-listing");
        let source = dir.join("missing.db");
        let backup_dir = crate::backups::backups_dir_for(&source, false);
        std::fs::create_dir_all(&backup_dir).unwrap();
        let backup = backup_dir.join("vaultspend-20260918-090000.db");
        std::fs::write(&backup, b"SQLite format 3\0plain fixture").unwrap();
        let paths = list_leftovers(&source, None)
            .unwrap()
            .into_iter()
            .map(|entry| entry.path)
            .collect::<Vec<_>>();
        assert_eq!(paths.len(), 1);
        std::fs::write(budget_core::protection::keyfile::key_file_path_for(&backup), b"key").unwrap();
        assert_eq!(delete_leftovers(&paths, &source, None, &dir.join("live.db")).unwrap(), paths);
        assert!(backup.exists());
    }

    #[test]
    fn non_plaintext_backup_without_a_key_is_preserved() {
        let dir = temp_dir("ciphertext-without-key");
        let source = dir.join("missing.db");
        let mirror = dir.join("mirror");
        std::fs::create_dir_all(&mirror).unwrap();
        let backup = mirror.join("vaultspend-20260918-090000.db");
        std::fs::write(&backup, b"not a SQLite plaintext header").unwrap();
        assert!(list_leftovers(&source, Some(&mirror)).unwrap().is_empty());
        let paths = vec![backup.display().to_string()];
        assert_eq!(delete_leftovers(&paths, &source, Some(&mirror), &dir.join("live.db")).unwrap(), paths);
        assert!(backup.exists());
    }

    #[test]
    fn canonical_alias_of_the_live_database_is_refused() {
        let dir = temp_dir("live-alias");
        let child = dir.join("child");
        std::fs::create_dir_all(&child).unwrap();
        let live = dir.join("live.db");
        std::fs::write(&live, b"SQLite format 3\0live fixture").unwrap();
        let alias = child.join("..").join("live.db");
        let paths = vec![alias.display().to_string()];
        assert_eq!(delete_leftovers(&paths, &alias, None, &live).unwrap(), paths);
        assert!(live.exists());
    }
}
