//! What a conversion to password protection leaves behind: the original plaintext database, its
//! plaintext backups, and (if the person separately agrees) any mirrored copies of them. Read-only
//! listing plus an explicit, bounded delete — never a general file-delete endpoint.
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct LeftoverEntry {
    pub path: String,
    pub kind: LeftoverKind,
    pub size_bytes: u64,
    /// False when it can't be shown to be this profile's and unchanged: it is listed, never deleted.
    pub can_delete: bool,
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
        legacy: true,
        ..Default::default()
    })
}

/// What a readable file was when its profile left it behind.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct FileMark {
    pub size: u64,
    pub modified: u64,
    pub sha256: String,
}

/// Everything one profile has left behind on this computer. A location says nothing about what is there
/// now, so each file also carries what it was: only a file that still matches is deleted.
#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct LeftBehind {
    #[serde(default)]
    pub data_files: BTreeSet<String>,
    #[serde(default)]
    pub marks: BTreeMap<String, FileMark>,
}

impl LeftBehind {
    /// Notes where a readable data file was left by a move or a restore, so it can be named later.
    pub fn remember(&mut self, data_file: &Path) {
        if matches!(plaintext_entry(data_file, LeftoverKind::OriginalDatabase), Ok(Some(_))) {
            self.data_files.insert(data_file.to_string_lossy().into_owned());
        }
    }

    /// Records the data file that turning protection on replaced, its readable backups and its own
    /// second-folder copies as they are now. Call it after the last write to the data file. A file that can't be read gets no mark, so it
    /// is listed for the person to check and never deleted.
    pub fn record(&mut self, data_file: &Path, mirror_dir: Option<&Path>) {
        self.data_files.insert(data_file.to_string_lossy().into_owned());
        let mut found = Vec::new();
        if let Ok(Some(entry)) = plaintext_entry(data_file, LeftoverKind::OriginalDatabase) {
            found.push(entry);
        }
        let backups_dir = crate::backups::backups_dir_for(data_file, false);
        let _ = collect_plaintext_dbs(&backups_dir, LeftoverKind::PlaintextBackup, false, true, &mut found);
        if let Some(mirror_dir) = mirror_dir {
            let suffix = crate::backups::second_copy_name(&backups_dir, ".db");
            let mut copies = Vec::new();
            let _ = collect_plaintext_dbs(mirror_dir, LeftoverKind::MirroredPlaintextBackup, false, false, &mut copies);
            found.extend(copies.into_iter().filter(|copy| copy.path.ends_with(&suffix)));
        }
        for entry in found {
            if let Some(mark) = mark_of(Path::new(&entry.path)) {
                self.marks.insert(entry.path, mark);
            }
        }
    }

    /// Someone is using this file again, so nothing recorded about it holds any longer.
    pub fn forget(&mut self, data_file: &Path) {
        let recorded = self.data_files.len() + self.marks.len();
        self.data_files.retain(|path| !same_file(Path::new(path), data_file));
        self.marks.retain(|path, _| !same_file(Path::new(path), data_file));
        // Whoever took over a file that was left behind has its backups too.
        if self.data_files.len() + self.marks.len() < recorded {
            let backups = crate::backups::backups_dir_for(data_file, false);
            self.marks.retain(|path, _| !same_folder(Path::new(path).parent(), Some(&backups)));
        }
    }
}

pub(crate) fn same_file(a: &Path, b: &Path) -> bool {
    a == b || std::fs::canonicalize(a).is_ok_and(|a| std::fs::canonicalize(b).is_ok_and(|b| a == b))
}

fn size_and_time(path: &Path) -> Option<(u64, u64)> {
    let metadata = std::fs::symlink_metadata(path).ok()?;
    let modified = metadata.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?;
    Some((metadata.len(), u64::try_from(modified.as_nanos()).ok()?))
}

fn sha256_of(file: &mut std::fs::File) -> std::io::Result<String> {
    let mut hash = Sha256::new();
    std::io::copy(file, &mut hash)?;
    Ok(format!("{:x}", hash.finalize()))
}

fn mark_of(path: &Path) -> Option<FileMark> {
    let (size, modified) = size_and_time(path)?;
    let sha256 = sha256_of(&mut std::fs::File::open(path).ok()?).ok()?;
    Some(FileMark { size, modified, sha256 })
}

/// Everywhere one profile's readable copies may be.
#[derive(Debug, Default, Clone)]
pub struct Origins {
    /// The readable file that turning protection on replaced.
    pub former: PathBuf,
    /// What this profile left behind, as recorded when it did.
    pub left: LeftBehind,
    /// The data files other profiles use now, which are never listed.
    pub others: Vec<PathBuf>,
    pub mirror: Option<PathBuf>,
    /// Converted before files were recorded, so the replaced file is offered as it always was.
    pub legacy: bool,
}

impl Origins {
    fn mark(&self, path: &Path) -> Option<&FileMark> {
        self.left
            .marks
            .iter()
            .find(|(recorded, _)| same_file(Path::new(recorded), path))
            .map(|(_, mark)| mark)
    }

    /// The cheap test for the list; deleting checks the contents.
    fn looks_unchanged(&self, path: &Path) -> bool {
        self.mark(path)
            .is_some_and(|mark| size_and_time(path) == Some((mark.size, mark.modified)))
    }

    /// Another profile keeps its data in this folder, so the folder's backups may be theirs.
    fn shared_folder(&self, data_file: &Path) -> bool {
        self.others.iter().any(|other| same_folder(other.parent(), data_file.parent()))
    }
}

/// The former data file and its backups, what was recorded before it, and the second folder. An earlier
/// folder is never scanned: only the exact files recorded there are looked at.
pub fn list_for(origins: &Origins) -> Result<Vec<LeftoverEntry>, String> {
    let former = origins.former.as_path();
    let legacy = origins.legacy;
    let theirs = origins.shared_folder(former);
    let mut out = Vec::new();

    if let Some(mut entry) = plaintext_entry(former, LeftoverKind::OriginalDatabase)? {
        entry.can_delete = legacy || origins.looks_unchanged(former);
        out.push(entry);
    } else if unreachable(former) {
        out.push(unseen(former));
    }
    let former_backups = crate::backups::backups_dir_for(former, false);
    let mut backups = Vec::new();
    collect_plaintext_dbs(&former_backups, LeftoverKind::PlaintextBackup, false, true, &mut backups)?;
    for mut entry in backups {
        let path = Path::new(&entry.path);
        entry.can_delete = !theirs && (legacy || origins.looks_unchanged(path));
        out.push(entry);
    }

    // What earlier moves and restores left. It is only ever named: a backup says nothing about who made
    // it, so what else is in those folders can't be shown to be this profile's.
    for raw in &origins.left.data_files {
        let path = Path::new(raw);
        match plaintext_entry(path, LeftoverKind::OriginalDatabase) {
            Ok(Some(entry)) => out.push(LeftoverEntry { can_delete: false, ..entry }),
            Ok(None) if !unreachable(path) => {}
            _ => out.push(unseen(path)),
        }
        let mut backups = Vec::new();
        // A folder that can't be read is already covered by the line for its data file.
        let _ = collect_plaintext_dbs(
            &crate::backups::backups_dir_for(path, false),
            LeftoverKind::PlaintextBackup,
            false,
            true,
            &mut backups,
        );
        out.extend(backups.into_iter().map(|entry| LeftoverEntry { can_delete: false, ..entry }));
    }

    if let Some(mirror_dir) = origins.mirror.as_deref() {
        let mut copies = Vec::new();
        collect_plaintext_dbs(mirror_dir, LeftoverKind::MirroredPlaintextBackup, true, true, &mut copies)?;
        let tag = |data_file: &Path| crate::backups::second_copy_name(&crate::backups::backups_dir_for(data_file, false), ".db");
        let ours = tag(former);
        for mut entry in copies {
            let name = Path::new(&entry.path).file_name().and_then(|n| n.to_str()).unwrap_or_default().to_owned();
            let tagged = names_its_data_folder(&name);
            // Another profile's own copies are not listed at all.
            if tagged && !name.ends_with(&ours) && origins.others.iter().any(|other| name.ends_with(&tag(other))) {
                continue;
            }
            // Copies from before names carried a tag can't be told apart; they sit behind their own tick box.
            // A tag names a data folder, so a folder that is shared doesn't say whose a copy is.
            entry.can_delete = !tagged || (!theirs && name.ends_with(&ours) && (legacy || origins.looks_unchanged(Path::new(&entry.path))));
            out.push(entry);
        }
    }

    let mut seen = std::collections::HashSet::new();
    out.retain(|entry| {
        let path = Path::new(&entry.path);
        !origins.others.iter().any(|other| same_file(other, path)) && seen.insert(std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf()))
    });
    Ok(out)
}

/// A drive that isn't connected reads as "not found", which is not proof the file is gone.
fn unreachable(data_file: &Path) -> bool {
    data_file.parent().is_some_and(|folder| !folder.exists())
}

fn unseen(data_file: &Path) -> LeftoverEntry {
    LeftoverEntry {
        path: data_file.display().to_string(),
        kind: LeftoverKind::OriginalDatabase,
        size_bytes: 0,
        can_delete: false,
    }
}

fn same_folder(a: Option<&Path>, b: Option<&Path>) -> bool {
    matches!((a, b), (Some(a), Some(b)) if same_file(a, b))
}

/// Whether a second-folder copy's name says which data folder it came from (`.from-1a2b3c4d.db`).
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
    let left = settings.left_behind.get(profile_id).cloned().unwrap_or_default();
    let others = crate::profiles::registered_profiles_strict(config_path)
        .map_err(|problem| format!("Couldn't check the profile registry: {}", problem.reason))?
        .into_iter()
        .filter(|profile| profile.id != profile_id)
        .map(|profile| profile.db_path)
        .collect();
    let legacy = !crate::profiles::former_is_recorded(config_path, profile_id)?;
    Ok(Some(Origins {
        former,
        left,
        others,
        mirror,
        legacy,
    }))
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
        can_delete: true,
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
        legacy: true,
        ..Default::default()
    };
    delete_for(paths, &origins, live_db_path)
}

pub fn delete_for(paths: &[String], origins: &Origins, live_db_path: &Path) -> Result<Vec<String>, String> {
    let allowed: std::collections::HashSet<String> = list_for(origins)?.into_iter().filter(|e| e.can_delete).map(|e| e.path).collect();
    let mut failed = Vec::new();
    for raw in paths {
        let path = PathBuf::from(raw);
        if !allowed.contains(raw)
            || same_file(&path, live_db_path)
            || !matches!(plaintext_entry(&path, LeftoverKind::OriginalDatabase), Ok(Some(_)))
            || !remove_if_unchanged(&path, origins.mark(&path))
        {
            failed.push(raw.clone());
        }
    }
    Ok(failed)
}

/// Removes a file only while holding it open against writers, so a program that has it open keeps it,
/// and only if its contents are still what was recorded. A journal beside it means it is unfinished.
fn remove_if_unchanged(path: &Path, mark: Option<&FileMark>) -> bool {
    let beside = |suffix: &str| {
        let mut name = path.as_os_str().to_owned();
        name.push(suffix);
        std::fs::symlink_metadata(PathBuf::from(name)).is_ok()
    };
    if beside("-journal") || beside("-wal") {
        return false;
    }
    let mut options = std::fs::OpenOptions::new();
    options.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        // FILE_SHARE_READ | FILE_SHARE_DELETE: opening fails if anyone holds it for writing.
        options.share_mode(0x1 | 0x4);
    }
    let Ok(mut file) = options.open(path) else { return false };
    if let Some(mark) = mark {
        if !sha256_of(&mut file).is_ok_and(|sha256| sha256 == mark.sha256) {
            return false;
        }
    }
    std::fs::remove_file(path).is_ok()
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

    fn sorted(paths: &[&PathBuf]) -> Vec<PathBuf> {
        let mut paths: Vec<_> = paths.iter().map(|p| std::fs::canonicalize(p).unwrap()).collect();
        paths.sort();
        paths
    }

    /// The files the list would delete, and the ones it only names.
    fn split(origins: &Origins) -> (Vec<PathBuf>, Vec<PathBuf>) {
        let mut sorted = (Vec::new(), Vec::new());
        for entry in list_for(origins).unwrap() {
            let path = std::fs::canonicalize(&entry.path).unwrap_or_else(|_| PathBuf::from(&entry.path));
            if entry.can_delete {
                sorted.0.push(path)
            } else {
                sorted.1.push(path)
            }
        }
        sorted.0.sort();
        sorted.1.sort();
        sorted
    }

    fn delete_all(origins: &Origins) -> Vec<String> {
        let paths: Vec<_> = list_for(origins).unwrap().into_iter().filter(|e| e.can_delete).map(|e| e.path).collect();
        delete_for(&paths, origins, Path::new("no-live-file.db")).unwrap()
    }

    fn change(path: &Path) {
        std::fs::write(path, b"SQLite format 3\0someone else's newer data").unwrap();
    }

    /// A profile that restored and was then protected: `(origins, [replaced file, its backups], data file it restored over)`.
    fn protected_after_a_restore(dir: &Path) -> (Origins, Vec<PathBuf>, PathBuf) {
        let older = plain(&dir.join("vaultspend.db"));
        let first = plain(&dir.join("backups/vaultspend-20260901-080000.db"));
        let second = plain(&dir.join("backups/vaultspend-20260902-080000.db"));
        let former = plain(&dir.join("vaultspend-restored-20260902-090000.db"));
        let mut left = LeftBehind::default();
        left.record(&older, None);
        left.record(&former, None);
        (
            Origins {
                former: former.clone(),
                left,
                ..Default::default()
            },
            vec![former, first, second],
            older,
        )
    }

    #[test]
    fn unchanged_files_beside_the_replaced_one_are_deleted() {
        let dir = temp_dir("restores");
        let (origins, files, older) = protected_after_a_restore(&dir);
        assert_eq!(split(&origins), (sorted(&files.iter().collect::<Vec<_>>()), sorted(&[&older])));
        assert!(delete_all(&origins).is_empty());
        assert!(files.iter().all(|file| !file.exists()));
        assert!(older.exists());
    }

    #[test]
    fn older_data_files_and_their_backups_are_listed_and_never_deleted() {
        let dir = temp_dir("moved");
        let old = plain(&dir.join("old/vaultspend.db"));
        let old_backup = plain(&dir.join("old/backups/vaultspend-20260901-080000.db"));
        let former = plain(&dir.join("new/vaultspend.db"));
        let mut left = LeftBehind::default();
        left.record(&old, None);
        left.record(&former, None);
        let origins = Origins {
            former: former.clone(),
            left,
            ..Default::default()
        };
        assert_eq!(split(&origins), (sorted(&[&former]), sorted(&[&old, &old_backup])));
        let all: Vec<_> = list_for(&origins).unwrap().into_iter().map(|e| e.path).collect();
        assert_eq!(delete_for(&all, &origins, Path::new("no-live-file.db")).unwrap().len(), 2);
        assert!(old.exists() && old_backup.exists() && !former.exists());
    }

    #[test]
    fn a_file_changed_since_it_was_left_is_named_and_never_deleted() {
        let dir = temp_dir("changed");
        let (origins, files, _) = protected_after_a_restore(&dir);
        change(&files[1]);
        let (deletable, to_check) = split(&origins);
        assert!(to_check.contains(&sorted(&[&files[1]])[0]) && !deletable.contains(&sorted(&[&files[1]])[0]));
        let all: Vec<_> = list_for(&origins).unwrap().into_iter().map(|e| e.path).collect();
        delete_for(&all, &origins, Path::new("no-live-file.db")).unwrap();
        assert!(files[1].exists(), "asked for by path, it is still refused");
    }

    #[test]
    fn contents_are_checked_at_deletion_even_when_size_and_time_match() {
        let dir = temp_dir("same-size");
        let (origins, files, _) = protected_after_a_restore(&dir);
        let time = std::fs::metadata(&files[0]).unwrap().modified().unwrap();
        std::fs::write(&files[0], b"SQLite format 3\0PLAIN").unwrap();
        std::fs::File::options().write(true).open(&files[0]).unwrap().set_modified(time).unwrap();
        assert_eq!(delete_all(&origins), vec![files[0].display().to_string()]);
        assert!(files[0].exists());
    }

    #[cfg(windows)]
    #[test]
    fn a_file_a_program_has_open_for_writing_or_with_a_journal_is_kept() {
        let dir = temp_dir("in-use");
        let (origins, files, _) = protected_after_a_restore(&dir);
        let held = std::fs::OpenOptions::new().read(true).write(true).open(&files[0]).unwrap();
        std::fs::write(dir.join("backups/vaultspend-20260901-080000.db-journal"), b"unfinished").unwrap();
        let failed = delete_all(&origins);
        assert_eq!(failed.len(), 2, "{failed:?}");
        assert!(files[0].exists() && files[1].exists());
        drop(held);
    }

    #[test]
    fn a_backup_added_after_protection_was_turned_on_is_not_touched() {
        let dir = temp_dir("added-later");
        let (origins, _, _) = protected_after_a_restore(&dir);
        let later = plain(&dir.join("backups/vaultspend-20261001-080000.db"));
        assert!(delete_all(&origins).is_empty());
        assert!(later.exists());
    }

    #[test]
    fn a_folder_another_profile_keeps_its_data_in_keeps_its_backups() {
        let dir = temp_dir("shared-folder");
        let (mut origins, files, _) = protected_after_a_restore(&dir);
        let theirs = plain(&dir.join("sam.db"));
        origins.others = vec![theirs.clone()];
        assert!(delete_all(&origins).is_empty());
        assert!(files[1].exists() && files[2].exists() && theirs.exists());
    }

    #[test]
    fn forgetting_a_path_that_is_in_use_again_stops_it_being_offered() {
        let dir = temp_dir("reused");
        let (mut origins, files, _) = protected_after_a_restore(&dir);
        origins.left.forget(&files[0]);
        assert!(delete_all(&origins).is_empty());
        assert!(files.iter().all(|file| file.exists()));
    }

    #[test]
    fn a_data_file_in_use_is_never_deleted() {
        let dir = temp_dir("back-in-use");
        let (origins, files, _) = protected_after_a_restore(&dir);
        let all: Vec<_> = list_for(&origins).unwrap().into_iter().filter(|e| e.can_delete).map(|e| e.path).collect();
        assert_eq!(delete_for(&all, &origins, &files[0]).unwrap().len(), 1);
        assert!(files[0].exists());
    }

    #[test]
    fn a_move_or_restore_notes_only_a_readable_data_file_and_marks_nothing() {
        let dir = temp_dir("remember");
        let readable = plain(&dir.join("vaultspend.db"));
        plain(&dir.join("backups/vaultspend-20260901-080000.db"));
        let encrypted = dir.join("protected.db");
        std::fs::write(&encrypted, [7u8; 64]).unwrap();
        let mut left = LeftBehind::default();

        for file in [&readable, &encrypted, &dir.join("gone.db")] {
            left.remember(file);
        }

        assert_eq!(left.data_files.iter().collect::<Vec<_>>(), [&readable.to_string_lossy().into_owned()]);
        assert!(left.marks.is_empty());
    }

    #[test]
    fn a_protected_profile_from_before_records_still_has_its_replaced_file_offered() {
        let dir = temp_dir("legacy");
        let former = plain(&dir.join("vaultspend.db"));
        let backup = plain(&dir.join("backups/vaultspend-20260901-080000.db"));
        let origins = Origins {
            former: former.clone(),
            legacy: true,
            ..Default::default()
        };
        assert!(delete_all(&origins).is_empty());
        assert!(!former.exists() && !backup.exists());
    }

    #[test]
    fn a_drive_that_is_not_connected_is_named_instead_of_being_forgotten() {
        let dir = temp_dir("unplugged");
        let away = plain(&dir.join("usb/vaultspend.db"));
        let former = plain(&dir.join("new/vaultspend.db"));
        let mut left = LeftBehind::default();
        left.record(&away, None);
        left.record(&former, None);
        std::fs::remove_dir_all(dir.join("usb")).unwrap();
        let origins = Origins {
            former: former.clone(),
            left,
            ..Default::default()
        };
        assert_eq!(split(&origins), (sorted(&[&former]), vec![away]));
    }

    #[test]
    fn a_replaced_file_on_a_drive_that_is_not_connected_is_still_named() {
        let dir = temp_dir("unplugged-former");
        let former = dir.join("usb/vaultspend.db");
        for legacy in [false, true] {
            let origins = Origins {
                former: former.clone(),
                legacy,
                ..Default::default()
            };
            assert_eq!(split(&origins), (vec![], vec![former.clone()]));
        }
    }

    fn second_copy(mirror: &Path, stamp: &str, data_file: &Path) -> PathBuf {
        let tag = backups::second_copy_name(&backups::backups_dir_for(data_file, false), ".db");
        plain(&mirror.join(format!("vaultspend-{stamp}{tag}")))
    }

    #[test]
    fn second_folder_copies_follow_the_same_rule_and_another_profiles_are_left_out() {
        let dir = temp_dir("mirror");
        let former = plain(&dir.join("mine/vaultspend.db"));
        let sam = plain(&dir.join("sam/vaultspend.db"));
        let mirror = dir.join("mirror");
        let ours = second_copy(&mirror, "20260901-080000", &former);
        let mut left = LeftBehind::default();
        left.record(&former, Some(&mirror));
        let added_later = second_copy(&mirror, "20261001-080000", &former);
        let theirs = second_copy(&mirror, "20260902-080000", &sam);
        let untagged = plain(&mirror.join("vaultspend-20260801-080000.db"));
        let origins = Origins {
            former: former.clone(),
            left,
            others: vec![sam],
            mirror: Some(mirror.clone()),
            legacy: false,
        };
        let (deletable, to_check) = split(&origins);
        assert_eq!(deletable, sorted(&[&former, &ours, &untagged]));
        assert_eq!(to_check, sorted(&[&added_later]));
        assert!(theirs.exists());
    }

    #[test]
    fn second_folder_copies_from_a_folder_another_profile_shares_are_not_deleted() {
        let dir = temp_dir("mirror-shared");
        let former = plain(&dir.join("vaultspend.db"));
        let sam = plain(&dir.join("sam.db"));
        let mirror = dir.join("mirror");
        let copy = second_copy(&mirror, "20260901-080000", &former);
        let mut left = LeftBehind::default();
        left.record(&former, Some(&mirror));
        for legacy in [false, true] {
            let origins = Origins {
                former: former.clone(),
                left: left.clone(),
                others: vec![sam.clone()],
                mirror: Some(mirror.clone()),
                legacy,
            };
            assert_eq!(split(&origins).1, sorted(&[&copy]));
        }
    }

    #[test]
    fn copies_in_a_second_folder_no_longer_chosen_are_never_deleted() {
        let dir = temp_dir("mirror-changed");
        let former = plain(&dir.join("mine/vaultspend.db"));
        let (mirror, other) = (dir.join("mirror"), dir.join("other-mirror"));
        std::fs::create_dir_all(&other).unwrap();
        let copy = second_copy(&mirror, "20260901-080000", &former);
        let mut left = LeftBehind::default();
        left.record(&former, Some(&mirror));
        for chosen in [None, Some(other)] {
            let origins = Origins {
                former: former.clone(),
                left: left.clone(),
                mirror: chosen,
                ..Default::default()
            };
            assert_eq!(split(&origins), (sorted(&[&former]), vec![]));
        }
        assert!(copy.exists());
    }

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("vaultspend-leftovers-test-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// A profile converted by the real conversion, as `(config, replaced file, protected file)`.
    fn converted(name: &str) -> (PathBuf, PathBuf, PathBuf) {
        let dir = temp_dir(name);
        let (config, former) = (dir.join("config.json"), dir.join("vaultspend.db"));
        let store = budget_core::store::Store::open(&former).unwrap();
        let now = chrono::NaiveDate::from_ymd_opt(2026, 9, 21).unwrap().and_hms_opt(9, 0, 0).unwrap();
        let (_, _, target) =
            crate::protection::transition::enable_protection(&config, "default", &former, &store, "correct horse battery staple", now).unwrap();
        (config, former, target)
    }

    fn may_delete_replaced_file(config: &Path, live: &Path) -> bool {
        let origins = origins_for(config, live, "default", &Default::default()).unwrap().unwrap();
        list_for(&origins)
            .unwrap()
            .into_iter()
            .find(|e| e.kind == LeftoverKind::OriginalDatabase)
            .unwrap()
            .can_delete
    }

    #[test]
    fn a_conversion_whose_record_was_lost_names_the_old_file_instead_of_deleting_it() {
        let (config, _, target) = converted("lost-record");

        assert!(!may_delete_replaced_file(&config, &target));
    }

    #[test]
    fn a_profile_converted_by_an_earlier_version_still_has_its_old_file_offered() {
        let (config, _, target) = converted("earlier-version");
        let registry = config.parent().unwrap().join("profiles.json");
        let mut json: serde_json::Value = serde_json::from_slice(&std::fs::read(&registry).unwrap()).unwrap();
        json["profiles"][0].as_object_mut().unwrap().remove("former_recorded");
        std::fs::write(&registry, json.to_string()).unwrap();

        assert!(may_delete_replaced_file(&config, &target));
    }

    #[test]
    fn a_file_someone_took_over_takes_its_backups_with_it() {
        let dir = temp_dir("taken-over");
        let data = plain(&dir.join("vaultspend.db"));
        plain(&dir.join("backups/vaultspend-20260901-080000.db"));
        let mut left = LeftBehind::default();
        left.record(&data, None);

        left.forget(&data);

        assert!(left.data_files.is_empty() && left.marks.is_empty(), "{:?}", left.marks.keys());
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
