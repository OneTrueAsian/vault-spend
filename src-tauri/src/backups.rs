//! Automatic and manual local backup snapshots of the live database, kept
//! next to wherever it actually lives (default AppData, or a relocated
//! folder — see `config.rs`). Every filename embeds its own timestamp
//! (`vaultspend-YYYYMMDD-HHMMSS.db`), so listing/pruning/sorting never
//! needs filesystem metadata — just string comparison, which is also
//! chronological given the fixed-width format.
use budget_core::store::Store;
use chrono::NaiveDateTime;
use std::path::{Path, PathBuf};

const BACKUP_PREFIX: &str = "vaultspend-";
const BACKUP_SUFFIX: &str = ".db";
const DEFAULT_KEEP: usize = 5;
const KEEP_SYNC: usize = 5;
const SYNC_MARK: &str = "_sync";
const AUTO_BACKUP_INTERVAL_HOURS: i64 = 24;
pub(crate) const BACKUP_NOT_SAVED: &str =
    "The backup couldn't be saved. Your data is unchanged. Make sure the drive with your data has free space, then try again.";
pub(crate) const COPY_FOLDER_NOT_WRITABLE: &str = "Vault Spend can't save files in that folder. Choose a folder you can write to.";
pub(crate) const BACKUP_LIST_FAILED: &str = "The list of backups couldn't be read. Try again in a moment.";
pub(crate) const RESTORE_FAILED: &str = "Nothing was restored. Your current data is unchanged. Try again, or choose a different backup.";
pub(crate) const RESTORE_SAFETY_BACKUP_FAILED: &str = "Nothing was restored because a backup of your current data couldn't be made first. Your current data is unchanged. Make sure the drive with your data has free space, then try again.";

/// What a person sees when a backup could not be checked. The technical detail follows it (`error_detail`, VS-71).
pub(crate) const BACKUP_NOT_VERIFIED: &str =
    "The backup couldn't be checked, so it wasn't kept. Your data is unchanged. Make sure the drive with your data has free space, then try again.";
pub(crate) const RESTORE_NOT_VERIFIED: &str =
    "The backup couldn't be read back correctly, so nothing was restored. Your current data is unchanged. Try again, or choose a different backup.";
pub(crate) const BACKUP_KEY_FILE_FAILED: &str =
    "The backup couldn't be saved because its key file couldn't be written. Your data is unchanged. Make sure the drive with your data has free space, then try again.";
pub(crate) const MIRROR_COPY_FAILED: &str =
    "The backup was saved, but its copy in your second backup folder couldn't be made. Check that the folder is still there and can be written to (Settings → Data → Automatic backups).";
pub(crate) const RESTORE_EMPTY_BACKUP: &str =
    "That backup is empty or damaged, so nothing was restored. Your current data is unchanged. Choose a different backup.";
pub(crate) const CHOSEN_FOLDER_COPY_FAILED: &str =
    "Vault Spend couldn't copy your latest backup to that folder. Check that it can be written to, then try again.";

// Test-only failpoint: truncates `path` when `name` is armed on this thread, so the verification
// that follows fails. Thread-local so parallel tests never disturb each other, and compiled out of
// every non-test build.
#[cfg(test)]
thread_local! {
    static CORRUPT_FAILPOINT: std::cell::Cell<Option<&'static str>> = const { std::cell::Cell::new(None) };
}
#[cfg(test)]
fn corrupt_failpoint(name: &str, path: &Path) {
    if CORRUPT_FAILPOINT.with(|c| c.get()) == Some(name) {
        let _ = std::fs::OpenOptions::new().write(true).open(path).and_then(|f| f.set_len(0));
    }
}
#[cfg(not(test))]
fn corrupt_failpoint(_name: &str, _path: &Path) {}

/// What `create_backup_full` did: the backup itself, and what happened to
/// the optional second copy (see `mirror_backup`).
pub struct BackupOutcome {
    pub filename: String,
    /// Where the second copy landed, when one was made.
    pub copied_to: Option<PathBuf>,
    /// Why the second copy failed, when it was attempted and did not work.
    /// A failed second copy never fails the backup itself.
    pub copy_error: Option<String>,
}

pub struct BackupInfo {
    pub filename: String,
    pub created_at: String,
    pub size_bytes: u64,
}

fn backup_filename(now: NaiveDateTime) -> String {
    format!("{BACKUP_PREFIX}{}{BACKUP_SUFFIX}", now.format("%Y%m%d-%H%M%S"))
}

/// The plain `backup_filename(now)` path, or a disambiguated `-N` variant
/// if that path is already taken — two backups computed within the same
/// second (a manual "Back up now" immediately followed by a restore's own
/// safety-snapshot, in practice) must never silently overwrite one
/// another; second-precision filenames alone can't tell them apart.
fn unique_backup_path(backups_dir: &Path, now: NaiveDateTime) -> PathBuf {
    let base = backups_dir.join(backup_filename(now));
    if !name_is_taken(&base) {
        return base;
    }
    // `_N` rather than `-N`: filenames sort lexicographically wherever
    // this crate treats sort order as chronological (`prune_backups`,
    // `list_backups`) — `_` (0x5F) sorts *after* `.` (0x2E), so a
    // disambiguated (later-created) file correctly sorts newer than the
    // plain one it collided with. A `-` (0x2D) sorts *before* `.`, which
    // silently inverted that ordering and was the actual cause of a
    // stale/empty backup outranking the real one in the UI in practice.
    let mut n = 2;
    loop {
        let candidate = backups_dir.join(format!("{BACKUP_PREFIX}{}_{n}{BACKUP_SUFFIX}", now.format("%Y%m%d-%H%M%S")));
        if !name_is_taken(&candidate) {
            return candidate;
        }
        n += 1;
    }
}

/// A backup name is taken by a database *or* by a leftover key file: publication refuses to
/// replace either, and an orphan key from an interrupted publication must not capture the name.
fn name_is_taken(db_path: &Path) -> bool {
    db_path.exists() || budget_core::protection::keyfile::key_file_path_for(db_path).exists()
}

/// A disambiguating `_N` suffix (see `unique_backup_path`) may follow the
/// fixed-width `YYYYMMDD-HHMMSS` (15 characters) timestamp — only that
/// leading slice is parsed, so a disambiguated filename still yields a
/// usable (if identical-to-the-second) display timestamp.
fn parse_backup_timestamp(filename: &str) -> Option<NaiveDateTime> {
    let stem = filename
        .strip_prefix(BACKUP_PREFIX)
        .or_else(|| filename.strip_prefix("pre-historical-moves-"))?
        .strip_suffix(BACKUP_SUFFIX)?;
    let timestamp_part = stem.get(0..15)?;
    NaiveDateTime::parse_from_str(timestamp_part, "%Y%m%d-%H%M%S").ok()
}

/// Given every backup filename currently on disk (any order), the ones
/// beyond the newest `keep` that should be deleted — pure, so directly
/// testable without a real filesystem. Filenames sort chronologically as
/// plain strings given the fixed-width timestamp format.
fn prune_backups(mut existing: Vec<String>, keep: usize) -> Vec<String> {
    existing.sort();
    let excess = existing.len().saturating_sub(keep);
    existing.into_iter().take(excess).collect()
}

/// Whether enough time has passed since the newest existing backup (or
/// there are none yet) to justify creating another one.
fn should_create_backup(existing: &[String], now: NaiveDateTime, interval_hours: i64) -> bool {
    let newest = existing.iter().filter_map(|f| parse_backup_timestamp(f)).max();
    match newest {
        None => true,
        Some(t) => (now - t).num_hours() >= interval_hours,
    }
}

/// Whether `name` is shaped like one of ours (`vaultspend-YYYYMMDD-HHMMSS[_N].db`) — the same test
/// `list_backup_filenames`/`prune_to_disk` already use to decide what a backups folder or a second
/// copy folder is allowed to touch, exposed so other modules that scan those same folders (e.g.
/// `protection::leftovers`) can apply the identical "only files named like ours" rule rather than a
/// looser one of their own.
pub(crate) fn is_our_backup_filename(name: &str) -> bool {
    (name.starts_with(BACKUP_PREFIX) || is_pre_migration_backup(name)) && name.ends_with(BACKUP_SUFFIX)
}

fn is_pre_migration_backup(name: &str) -> bool {
    name.starts_with("pre-historical-moves-") && name.ends_with(".db")
}

fn list_backup_filenames(backups_dir: &Path) -> std::io::Result<Vec<String>> {
    if !backups_dir.exists() {
        return Ok(Vec::new());
    }
    let mut result = Vec::new();
    for entry in std::fs::read_dir(backups_dir)? {
        let name = entry?.file_name();
        if let Some(name) = name.to_str() {
            if is_our_backup_filename(name) && !is_pre_migration_backup(name) {
                result.push(name.to_string());
            }
        }
    }
    Ok(result)
}

/// Staging files never match `list_backup_filenames` (they don't start with `vaultspend-`), so a
/// half-written copy can never be listed, pruned around, or restored as a backup.
const STAGING_PREFIX: &str = ".vaultspend-backup-";
const STAGING_SUFFIX: &str = ".partial";

/// A unique staging path inside `dir` (the destination folder, so the publishing rename never
/// crosses a filesystem), outside the recognized backup filename pattern.
fn staging_path(dir: &Path) -> PathBuf {
    static COUNTER: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let n = COUNTER.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    dir.join(format!("{STAGING_PREFIX}{}-{nanos}-{n}{STAGING_SUFFIX}", std::process::id()))
}

/// The process id in a staging file's name, when `name` is exactly the shape `staging_path` makes
/// (`.vaultspend-backup-<pid>-<nanos>-<n>.partial`). Anything else is not ours.
fn staging_file_pid(name: &str) -> Option<u32> {
    let mut parts = name.strip_prefix(STAGING_PREFIX)?.strip_suffix(STAGING_SUFFIX)?.split('-');
    let pid = parts.next()?.parse().ok()?;
    parts.next()?.parse::<u128>().ok()?;
    parts.next()?.parse::<u64>().ok()?;
    parts.next().is_none().then_some(pid)
}

/// Whether `name` is a half-written copy made by `staging_path`. Such a file is a plaintext (or
/// protected) database in progress, so the "delete plaintext leftovers" scan lists it too.
pub(crate) fn is_our_staging_filename(name: &str) -> bool {
    staging_file_pid(name).is_some()
}

/// How old a staging file from another process must be before it counts as abandoned. A second
/// Vault Spend window may be writing one right now, and a copy to a stalled drive stops touching it.
const ABANDONED_STAGING_AGE: std::time::Duration = std::time::Duration::from_secs(10 * 60);

/// Removes half-written copies an earlier run abandoned in `dir` (the second backup folder). Only
/// files named exactly like our staging files are considered: ones from this process (call this
/// only while holding `MIRROR_ONE_AT_A_TIME`, when none of them can be in use) and ones from another
/// process that have not been touched for `min_age`. Best-effort: a file that will not delete is left.
fn remove_abandoned_staging_files(dir: &Path, min_age: std::time::Duration) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let Some(pid) = entry.file_name().to_str().and_then(staging_file_pid) else {
            continue;
        };
        let Ok(metadata) = std::fs::symlink_metadata(entry.path()) else {
            continue;
        };
        if !metadata.file_type().is_file() {
            continue;
        }
        let old_enough = metadata
            .modified()
            .ok()
            .and_then(|modified| modified.elapsed().ok())
            .is_some_and(|age| age >= min_age);
        if pid == std::process::id() || old_enough {
            remove_staged(&entry.path());
        }
    }
}

/// Removes this operation's own staging artifacts: the staged database, its staged key, and any
/// SQLite sidecar a verifying open may have left. Never touches anything else.
fn remove_staged(staged_db: &Path) {
    let _ = std::fs::remove_file(budget_core::protection::keyfile::key_file_path_for(staged_db));
    for suffix in ["", "-journal", "-wal", "-shm"] {
        let mut name = staged_db.as_os_str().to_os_string();
        name.push(suffix);
        let _ = std::fs::remove_file(PathBuf::from(name));
    }
}

/// Best-effort flush of a finished file to stable storage before it is renamed into place. Errors
/// are ignored: a flush is defence in depth, and the rename below is what makes a backup visible.
fn flush_to_disk(path: &Path) {
    if let Ok(file) = std::fs::OpenOptions::new().write(true).open(path) {
        let _ = file.sync_all();
    }
}

/// Publishes a finished, verified, closed staged backup as `final_db`. The key (when there is
/// one) goes first and the database last, so a listed `.db` always has its key; a crash between
/// the two renames leaves only an orphan key, which nothing lists. Never replaces an existing
/// database or key file. Two renames are not one atomic transaction, and the flush is best-effort:
/// this defends against the process dying, not against every power failure.
fn publish_staged_backup(staged_db: &Path, final_db: &Path) -> Result<(), String> {
    publish_with_checkpoints(staged_db, final_db, "backup_after_key_publication", "backup_after_database_publication")
}

fn publish_with_checkpoints(staged_db: &Path, final_db: &Path, after_key: &str, after_database: &str) -> Result<(), String> {
    let staged_key = budget_core::protection::keyfile::key_file_path_for(staged_db);
    let final_key = budget_core::protection::keyfile::key_file_path_for(final_db);
    if final_db.exists() || final_key.exists() {
        return Err(format!("{} already exists, so the new backup was not saved over it", final_db.display()));
    }
    let has_key = staged_key.exists();
    flush_to_disk(staged_db);
    if has_key {
        flush_to_disk(&staged_key);
        std::fs::rename(&staged_key, &final_key).map_err(|e| format!("couldn't publish the backup's key file: {e}"))?;
    }
    crate::protection::transition::debug_failpoint(after_key);
    if let Err(e) = std::fs::rename(staged_db, final_db) {
        if has_key {
            let _ = std::fs::remove_file(&final_key);
        }
        return Err(format!("couldn't publish the backup: {e}"));
    }
    crate::protection::transition::debug_failpoint(after_database);
    Ok(())
}

/// Whether two files hold exactly the same bytes, streamed so a large database is never held whole.
fn files_identical(a: &Path, b: &Path) -> std::io::Result<bool> {
    use std::io::Read;
    if std::fs::metadata(a)?.len() != std::fs::metadata(b)?.len() {
        return Ok(false);
    }
    let (mut fa, mut fb) = (
        std::io::BufReader::new(std::fs::File::open(a)?),
        std::io::BufReader::new(std::fs::File::open(b)?),
    );
    let (mut ba, mut bb) = (vec![0u8; 64 * 1024], vec![0u8; 64 * 1024]);
    loop {
        let n = fa.read(&mut ba)?;
        if n == 0 {
            return Ok(true);
        }
        fb.read_exact(&mut bb[..n])?;
        if ba[..n] != bb[..n] {
            return Ok(false);
        }
    }
}

fn prune_to_disk(backups_dir: &Path, keep: usize) {
    prune_matching(backups_dir, keep, |_| true);
}

/// `prune_to_disk`, counting and removing only the backups whose names `ours` accepts.
fn prune_matching(backups_dir: &Path, keep: usize, ours: impl Fn(&str) -> bool) {
    let existing: Vec<String> = match list_backup_filenames(backups_dir) {
        Ok(existing) => existing.into_iter().filter(|name| ours(name)).collect(),
        Err(e) => {
            // Pruning is housekeeping: it must never fail a backup that was already saved.
            eprintln!("couldn't tidy old backups in {}: {e}", backups_dir.display());
            return;
        }
    };
    let (before_sync, others): (Vec<_>, Vec<_>) = existing.into_iter().partition(|name| name.contains(SYNC_MARK));
    for filename in prune_backups(others, keep).into_iter().chain(prune_backups(before_sync, KEEP_SYNC)) {
        // Best-effort: a backup that fails to delete (e.g. briefly locked
        // by antivirus scanning) just means one extra file survives past
        // the retention target, not a functional failure worth surfacing.
        let path = backups_dir.join(filename);
        let _ = std::fs::remove_file(budget_core::protection::keyfile::key_file_path_for(&path));
        let _ = std::fs::remove_file(path);
    }
}

/// A backup that opens without erroring isn't necessarily a *correct* one:
/// `Store::open` on a schema-less or truncated file silently heals it into
/// a valid but **empty** database (`init_schema`'s `CREATE TABLE IF NOT
/// EXISTS` runs regardless) — so "does it open" can't distinguish a real
/// backup from one left behind by an interrupted write (observed in
/// practice: a freshly-created destination file occasionally comes back
/// as 0 bytes with a stray `-journal` sibling, most likely a transient
/// Windows filesystem/antivirus interaction with a brand-new file rather
/// than anything `Store::backup_to`/SQLite's backup API did wrong). This
/// compares row counts against the source instead, which a merely-empty
/// database can't fake.
fn verify_backup(source: &Store, dest_path: &Path) -> Result<(), String> {
    let today = chrono::Local::now().date_naive();
    let expected_accounts = source.list_accounts(today).map_err(|e| e.to_string())?.len();
    let expected_transactions = source.all_transactions().map_err(|e| e.to_string())?.len();

    let key = match source.db_key_bytes() {
        Some(bytes) => budget_core::store::DatabaseKey::Raw(bytes),
        None => budget_core::store::DatabaseKey::Plaintext,
    };
    let backup = Store::open_with_key(dest_path, key).map_err(|e| e.to_string())?;
    let actual_accounts = backup.list_accounts(today).map_err(|e| e.to_string())?.len();
    let actual_transactions = backup.all_transactions().map_err(|e| e.to_string())?.len();

    if actual_accounts != expected_accounts || actual_transactions != expected_transactions {
        return Err(format!(
            "expected {expected_accounts} account(s) / {expected_transactions} transaction(s), got {actual_accounts} / {actual_transactions}"
        ));
    }
    Ok(())
}

/// Creates one timestamped backup of `store` in `backups_dir` via
/// `Store::backup_to`, verifies it (see `verify_backup`) with a couple of
/// retries for the transient-write-interference case, then prunes down to
/// the newest `DEFAULT_KEEP`. A backup that never verifies within the
/// retry budget is deleted rather than left in the list looking like a
/// real one. Used by both the manual "Back up now" command and the
/// automatic launch-time check.
pub fn create_backup(
    store: &Store,
    source_db_path: &Path,
    backups_dir: &Path,
    copy_dir: Option<&Path>,
    now: NaiveDateTime,
) -> Result<String, String> {
    let outcome = create_backup_full(store, source_db_path, backups_dir, copy_dir, now)?;
    if let Some(error) = &outcome.copy_error {
        eprintln!("second backup copy failed (the backup itself succeeded): {error}");
    }
    Ok(outcome.filename)
}

/// Whether two paths name the same folder — canonical paths when both
/// exist, otherwise a plain comparison (a folder that doesn't exist yet
/// can't be the one backups already live in).
fn same_folder(a: &Path, b: &Path) -> bool {
    match (a.canonicalize(), b.canonicalize()) {
        (Ok(x), Ok(y)) => x == y,
        _ => a == b,
    }
}

/// Copies the newest backup into the folder a person has just chosen as their second backup
/// folder. A failure is reported in plain words, with the detail after them (`error_detail`, VS-71).
pub fn mirror_latest_to_chosen_folder(backups_dir: &Path, filename: &str, copy_dir: &Path) -> Result<PathBuf, String> {
    mirror_backup(backups_dir, filename, copy_dir).map_err(|e| crate::error_detail::with_detail(CHOSEN_FOLDER_COPY_FAILED, e))
}

/// Checks `copy_dir` can serve as the second backup folder: not the folder
/// backups already live in, already there (a mistyped path must not quietly
/// make a new folder somewhere unintended — the person creates it, or picks
/// one with Browse), and writable (proved by writing and removing a probe
/// file, since a read-only or unplugged drive otherwise only shows up at the
/// next backup).
pub fn check_copy_dir(backups_dir: &Path, copy_dir: &Path) -> Result<(), String> {
    if same_folder(backups_dir, copy_dir) {
        return Err("choose a different folder than the one your backups are already kept in".to_string());
    }
    if !copy_dir.exists() {
        return Err(format!(
            "{} doesn't exist. Create the folder first, or use Browse… to pick one that does.",
            copy_dir.display()
        ));
    }
    if !copy_dir.is_dir() {
        return Err(format!("{} isn't a folder.", copy_dir.display()));
    }
    let probe = copy_dir.join(".vaultspend-write-test");
    std::fs::write(&probe, b"ok")
        .map_err(|e| crate::error_detail::with_detail(COPY_FOLDER_NOT_WRITABLE, format_args!("couldn't write to {}: {e}", copy_dir.display())))?;
    let _ = std::fs::remove_file(&probe);
    Ok(())
}

/// The end of every second-folder copy made from this computer's data folder that holds `backups_dir`.
/// Plain and protected backups of a folder share it, so turning protection on keeps counting the same
/// copies. Windows' computer name is included because two computers can sync into one folder and keep
/// their data at the same path. Elsewhere `COMPUTERNAME` is normally unset, so only the path counts.
fn second_copy_suffix(backups_dir: &Path) -> String {
    use sha2::{Digest, Sha256};
    let mut data_folder = backups_dir;
    if data_folder.file_name().is_some_and(|n| n == "protected") {
        data_folder = data_folder.parent().unwrap_or(data_folder);
    }
    let computer = std::env::var("COMPUTERNAME").unwrap_or_default();
    let digest = Sha256::digest(format!("{computer}\n{}", data_folder.display()).as_bytes());
    let tag: String = digest.iter().take(4).map(|byte| format!("{byte:02x}")).collect();
    format!(".from-{tag}{BACKUP_SUFFIX}")
}

/// The name the backup `filename` has in the second folder.
pub(crate) fn second_copy_name(backups_dir: &Path, filename: &str) -> String {
    let stem = filename.strip_suffix(BACKUP_SUFFIX).unwrap_or(filename);
    format!("{stem}{}", second_copy_suffix(backups_dir))
}

/// Copies the backup `filename` from `backups_dir` into `copy_dir` (staged, proven identical byte
/// for byte, then published — never over an existing file of the same name unless that file already
/// is the identical copy), and trims this data folder's copies in `copy_dir` to the newest
/// `DEFAULT_KEEP`. Another profile's copies, copies whose names don't say where they came from, and
/// anything else in the folder are never touched. Returns the copy's path.
pub fn mirror_backup(backups_dir: &Path, filename: &str, copy_dir: &Path) -> Result<PathBuf, String> {
    let _one_at_a_time = MIRROR_ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
    check_copy_dir(backups_dir, copy_dir)?;
    remove_abandoned_staging_files(copy_dir, ABANDONED_STAGING_AGE);
    crate::open_timing::mark("mirror_check_folder");
    let source = backups_dir.join(filename);
    let dest = copy_dir.join(second_copy_name(backups_dir, filename));
    let suffix = second_copy_suffix(backups_dir);
    let ours = |name: &str| name.ends_with(&suffix);
    let source_key = budget_core::protection::keyfile::key_file_path_for(&source);

    // Already there, byte for byte (e.g. the same folder chosen again): nothing to publish.
    if dest.exists() && files_identical(&source, &dest).unwrap_or(false) {
        let dest_key = budget_core::protection::keyfile::key_file_path_for(&dest);
        let key_matches = !source_key.exists() || (dest_key.exists() && files_identical(&source_key, &dest_key).unwrap_or(false));
        if key_matches {
            prune_matching(copy_dir, DEFAULT_KEEP, ours);
            return Ok(dest);
        }
    }

    // Stage an exact copy of the already verified local files inside the destination folder, prove
    // it byte for byte, and only then publish it: an unplugged drive or a kill mid-copy leaves
    // nothing that lists as a backup, and an existing file of the same name is never replaced.
    let staged = staging_path(copy_dir);
    let staged_key = budget_core::protection::keyfile::key_file_path_for(&staged);
    let stage = || -> Result<(), String> {
        std::fs::copy(&source, &staged).map_err(|e| format!("couldn't copy to {}: {e}", dest.display()))?;
        if source_key.exists() {
            std::fs::copy(&source_key, &staged_key).map_err(|e| format!("couldn't mirror the backup's key file: {e}"))?;
        }
        crate::open_timing::mark("mirror_copy");
        let same_db = files_identical(&source, &staged).map_err(|e| e.to_string())?;
        let same_key = !source_key.exists() || files_identical(&source_key, &staged_key).map_err(|e| e.to_string())?;
        crate::open_timing::mark("mirror_compare");
        if !(same_db && same_key) {
            return Err(format!("the copy in {} did not match the backup it was made from", copy_dir.display()));
        }
        Ok(())
    };
    if let Err(e) = stage() {
        remove_staged(&staged);
        return Err(crate::error_detail::with_detail(
            MIRROR_COPY_FAILED,
            format_args!("second backup copy failed: {e}"),
        ));
    }
    crate::protection::transition::debug_failpoint("mirror_after_staged_copy");
    if let Err(e) = publish_with_checkpoints(&staged, &dest, "mirror_after_key_publication", "mirror_after_database_publication") {
        remove_staged(&staged);
        return Err(crate::error_detail::with_detail(
            MIRROR_COPY_FAILED,
            format_args!("second backup copy couldn't be published: {e}"),
        ));
    }
    crate::open_timing::mark("mirror_publish");
    prune_matching(copy_dir, DEFAULT_KEEP, ours);
    crate::open_timing::mark("mirror_prune");
    Ok(dest)
}

/// `create_backup`, plus the optional second copy: when `copy_dir` is
/// given, the fresh backup is also mirrored there. A second copy that
/// fails is reported in the outcome rather than failing the backup — the
/// local one is still good.
pub fn create_backup_full(
    store: &Store,
    source_db_path: &Path,
    backups_dir: &Path,
    copy_dir: Option<&Path>,
    now: NaiveDateTime,
) -> Result<BackupOutcome, String> {
    let filename = create_local_backup(store, source_db_path, backups_dir, now)?;
    let mut copied_to = None;
    let mut copy_error = None;
    if let Some(dir) = copy_dir {
        match mirror_backup(backups_dir, &filename, dir) {
            Ok(path) => copied_to = Some(path),
            Err(e) => copy_error = Some(crate::error_detail::with_detail(MIRROR_COPY_FAILED, e)),
        }
    }
    Ok(BackupOutcome {
        filename,
        copied_to,
        copy_error,
    })
}

fn create_local_backup(store: &Store, source_db_path: &Path, backups_dir: &Path, now: NaiveDateTime) -> Result<String, String> {
    std::fs::create_dir_all(backups_dir)
        .map_err(|e| crate::error_detail::with_detail(BACKUP_NOT_SAVED, format_args!("couldn't create the backups folder: {e}")))?;
    write_local_backup(store, source_db_path, backups_dir, unique_backup_path(backups_dir, now))
}

fn write_local_backup(store: &Store, source_db_path: &Path, backups_dir: &Path, final_path: PathBuf) -> Result<String, String> {
    let filename = final_path.file_name().expect("just built from a filename").to_string_lossy().to_string();

    // Build and verify the snapshot under a staging name no listing recognizes, and publish it only
    // once it is complete (see `publish_staged_backup`): an error or a kill at any earlier point can
    // never leave something that lists as a backup.
    let staged = staging_path(backups_dir);
    let staged_key = budget_core::protection::keyfile::key_file_path_for(&staged);

    const MAX_ATTEMPTS: u32 = 3;
    let mut last_error = String::new();
    for attempt in 1..=MAX_ATTEMPTS {
        remove_staged(&staged);
        if let Err(e) = store.backup_to(&staged) {
            remove_staged(&staged);
            return Err(crate::error_detail::with_detail(
                BACKUP_NOT_SAVED,
                format_args!("couldn't write the backup: {e}"),
            ));
        }
        crate::open_timing::mark("backup_write");
        if store.is_encrypted() {
            let source_key_path = budget_core::protection::keyfile::key_file_path_for(source_db_path);
            if let Err(e) = std::fs::copy(&source_key_path, &staged_key) {
                remove_staged(&staged);
                return Err(crate::error_detail::with_detail(
                    BACKUP_KEY_FILE_FAILED,
                    format_args!("couldn't write the backup's key file: {e}"),
                ));
            }
        }
        corrupt_failpoint("backup_corrupt_staged", &staged);
        crate::protection::transition::debug_failpoint("backup_after_staged_copy");
        match verify_backup(store, &staged) {
            Ok(()) => {
                crate::open_timing::mark("backup_verify");
                crate::open_timing::note_count("backup_attempts", attempt as u64);
                crate::protection::transition::debug_failpoint("backup_after_verification");
                if let Err(e) = publish_staged_backup(&staged, &final_path) {
                    remove_staged(&staged);
                    return Err(crate::error_detail::with_detail(
                        BACKUP_NOT_SAVED,
                        format_args!("couldn't publish the backup: {e}"),
                    ));
                }
                crate::open_timing::mark("backup_publish");
                prune_to_disk(backups_dir, DEFAULT_KEEP);
                crate::open_timing::mark("backup_prune");
                return Ok(filename);
            }
            Err(e) => {
                last_error = e;
                if attempt < MAX_ATTEMPTS {
                    std::thread::sleep(std::time::Duration::from_millis(200));
                }
            }
        }
    }
    remove_staged(&staged);
    Err(crate::error_detail::with_detail(
        BACKUP_NOT_VERIFIED,
        format_args!("backup did not verify after {MAX_ATTEMPTS} attempts: {last_error}"),
    ))
}

/// The backup made before a phone's changes are applied. Kept apart from the others, so frequent
/// syncing doesn't push out the daily ones. Not copied to the second folder.
pub fn create_sync_backup(store: &Store, source_db_path: &Path, backups_dir: &Path, now: NaiveDateTime) -> Result<String, String> {
    std::fs::create_dir_all(backups_dir)
        .map_err(|e| crate::error_detail::with_detail(BACKUP_NOT_SAVED, format_args!("couldn't create the backups folder: {e}")))?;
    let stamp = now.format("%Y%m%d-%H%M%S");
    let mut path = backups_dir.join(format!("{BACKUP_PREFIX}{stamp}{SYNC_MARK}{BACKUP_SUFFIX}"));
    let mut n = 2;
    while name_is_taken(&path) {
        path = backups_dir.join(format!("{BACKUP_PREFIX}{stamp}{SYNC_MARK}{n}{BACKUP_SUFFIX}"));
        n += 1;
    }
    write_local_backup(store, source_db_path, backups_dir, path)
}

/// Whether the newest backup in `backups_dir` is old enough (or there is none) for a new one.
fn backup_is_due(backups_dir: &Path, now: NaiveDateTime) -> Result<bool, String> {
    std::fs::create_dir_all(backups_dir)
        .map_err(|e| crate::error_detail::with_detail(BACKUP_NOT_SAVED, format_args!("couldn't create the backups folder: {e}")))?;
    let existing = list_backup_filenames(backups_dir)
        .map_err(|e| crate::error_detail::with_detail(BACKUP_LIST_FAILED, format_args!("couldn't read the backups folder: {e}")))?;
    crate::open_timing::mark("backup_list");
    // A backup made for a sync doesn't stand in for the daily one: only a few of those are kept.
    let regular: Vec<String> = existing.iter().filter(|name| !name.contains(SYNC_MARK)).cloned().collect();
    let due = should_create_backup(&regular, now, AUTO_BACKUP_INTERVAL_HOURS);
    crate::open_timing::note_bool("backup_due", due);
    if let Some(newest) = existing.iter().filter_map(|f| parse_backup_timestamp(f)).max() {
        crate::open_timing::note_count("hours_since_newest_backup", (now - newest).num_hours().max(0) as u64);
    }
    Ok(due)
}

/// Creates a backup only if the newest existing one is more than 24h old
/// (or none exist yet) — the launch-time automatic check, distinct from
/// the always-runs manual "Back up now" button.
pub fn create_backup_if_due(
    store: &Store,
    source_db_path: &Path,
    backups_dir: &Path,
    copy_dir: Option<&Path>,
    now: NaiveDateTime,
) -> Result<Option<String>, String> {
    if backup_is_due(backups_dir, now)? {
        Ok(Some(create_backup(store, source_db_path, backups_dir, copy_dir, now)?))
    } else {
        Ok(None)
    }
}

/// A second-folder copy of a backup that is already saved locally, waiting to be made.
pub struct PendingCopy {
    backups_dir: PathBuf,
    filename: String,
    copy_dir: PathBuf,
}

/// Like `create_backup_if_due`, but only the local backup is made here. The copy to `copy_dir` is
/// handed back to be made later.
pub fn create_backup_if_due_copy_later(
    store: &Store,
    source_db_path: &Path,
    backups_dir: &Path,
    copy_dir: Option<&Path>,
    now: NaiveDateTime,
) -> Result<Option<PendingCopy>, String> {
    if !backup_is_due(backups_dir, now)? {
        return Ok(None);
    }
    let filename = create_local_backup(store, source_db_path, backups_dir, now)?;
    Ok(copy_dir.map(|dir| PendingCopy {
        backups_dir: backups_dir.to_path_buf(),
        filename,
        copy_dir: dir.to_path_buf(),
    }))
}

/// How long a caller that must not race a second-folder copy waits for one that is running.
const COPY_WAIT_LIMIT: std::time::Duration = std::time::Duration::from_secs(30);

/// How many background second-folder copies are running, so callers that must not race one (a
/// password-protection change, "Back up now", choosing a new second folder) can wait for them.
static COPIES_RUNNING: std::sync::Mutex<usize> = std::sync::Mutex::new(0);
static COPIES_FINISHED: std::sync::Condvar = std::sync::Condvar::new();

/// Counts one running copy for as long as it lives, including when its thread panics or never starts.
struct CopyRunning;

impl CopyRunning {
    fn start() -> Self {
        *COPIES_RUNNING.lock().unwrap_or_else(|e| e.into_inner()) += 1;
        CopyRunning
    }
}

impl Drop for CopyRunning {
    fn drop(&mut self) {
        let mut running = COPIES_RUNNING.lock().unwrap_or_else(|e| e.into_inner());
        *running = running.saturating_sub(1);
        COPIES_FINISHED.notify_all();
    }
}

/// Only one copy to a second folder runs at a time: two at once would share the write-test file and
/// prune the folder against each other.
static MIRROR_ONE_AT_A_TIME: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// Left in the local backups folder while a second-folder copy is not finished, holding the backup's
/// file name. Closing the app part way through a copy leaves it behind, and the next open finishes the job.
const SECOND_COPY_MARKER: &str = ".vaultspend-second-copy-pending";

fn second_copy_marker_path(backups_dir: &Path) -> PathBuf {
    backups_dir.join(SECOND_COPY_MARKER)
}

impl PendingCopy {
    /// Writes the reminder that this copy is not finished.
    fn remember(&self) {
        let _ = std::fs::write(second_copy_marker_path(&self.backups_dir), &self.filename);
    }

    /// Clears the reminder, unless a newer copy has since written its own over it.
    fn forget(&self) {
        let marker = second_copy_marker_path(&self.backups_dir);
        if std::fs::read_to_string(&marker).is_ok_and(|text| text.trim() == self.filename) {
            let _ = std::fs::remove_file(marker);
        }
    }

    /// Makes the copy on a background thread, so a second folder on a slow or sleeping drive cannot
    /// hold up whatever started it. A failure is logged and never reported to the page, as before:
    /// the local backup is already saved, and the reminder stays so the next open tries again.
    /// Closing the app while the copy runs abandons it, leaving only a partial file that no listing
    /// recognizes (see `staging_path`).
    pub fn start_in_background(self) {
        self.remember();
        let running = CopyRunning::start();
        let spawned = std::thread::Builder::new().name("vaultspend-backup-copy".to_string()).spawn(move || {
            let _running = running;
            let began = std::time::Instant::now();
            let result = mirror_backup(&self.backups_dir, &self.filename, &self.copy_dir);
            crate::open_timing::record_background("backup_second_copy", began.elapsed(), result.is_ok());
            match result {
                Ok(_) => self.forget(),
                Err(e) => eprintln!(
                    "second backup copy failed (the backup itself succeeded): {}",
                    crate::error_detail::with_detail(MIRROR_COPY_FAILED, e)
                ),
            }
        });
        if let Err(e) = spawned {
            eprintln!("couldn't start the second backup copy: {e}");
        }
    }
}

/// If the last second-folder copy was left unfinished (the app closed first, or the folder could not be
/// reached), makes it in the background. Does nothing, and never looks at the second folder, when no
/// copy was left unfinished.
pub fn retry_unfinished_copy(backups_dir: &Path, copy_dir: Option<&Path>) {
    let marker = second_copy_marker_path(backups_dir);
    let Ok(text) = std::fs::read_to_string(&marker) else { return };
    let filename = text.trim().to_string();
    let still_there = is_our_backup_filename(&filename) && !filename.contains(['/', '\\']) && backups_dir.join(&filename).exists();
    match copy_dir {
        Some(copy_dir) if still_there => PendingCopy {
            backups_dir: backups_dir.to_path_buf(),
            filename,
            copy_dir: copy_dir.to_path_buf(),
        }
        .start_in_background(),
        // The backup was pruned, or the second folder was turned off: there is nothing left to finish.
        _ => {
            let _ = std::fs::remove_file(&marker);
        }
    }
}

/// Waits until no background copy is running, for at most `limit`. False if one was still running.
pub fn wait_for_background_copies_up_to(limit: std::time::Duration) -> bool {
    let running = COPIES_RUNNING.lock().unwrap_or_else(|e| e.into_inner());
    let (running, _) = COPIES_FINISHED
        .wait_timeout_while(running, limit, |n| *n > 0)
        .unwrap_or_else(|e| e.into_inner());
    *running == 0
}

/// Waits (up to 30 seconds, so a drive that never answers cannot freeze anything) for a background
/// second-folder copy that is running. Call it before something that must not race one.
pub fn wait_for_background_copies() {
    let _ = wait_for_background_copies_up_to(COPY_WAIT_LIMIT);
}

/// Like `wait_for_background_copies`, but a copy that is still running when the time is up is an
/// error to hand back, so a protection change never goes ahead while a copy that could land in
/// plaintext is still being made.
pub fn wait_for_background_copies_or_stop() -> Result<(), String> {
    wait_for_background_copies_or_stop_within(COPY_WAIT_LIMIT)
}

fn wait_for_background_copies_or_stop_within(limit: std::time::Duration) -> Result<(), String> {
    if wait_for_background_copies_up_to(limit) {
        Ok(())
    } else {
        Err("A backup copy is still being made. Try again in a minute.".to_string())
    }
}

/// Every backup on disk, newest first, with its display timestamp (parsed
/// from the filename, not filesystem metadata — stable even if the file
/// was copied/moved and its mtime changed) and size.
pub fn list_backups(backups_dir: &Path, is_encrypted: bool) -> Result<Vec<BackupInfo>, String> {
    let mut filenames = list_backup_filenames(backups_dir)
        .map_err(|e| crate::error_detail::with_detail(BACKUP_LIST_FAILED, format_args!("couldn't read the backups folder: {e}")))?;
    // Keep upgrade safety copies visible/restorable but outside ordinary retention pruning.
    if backups_dir.exists() {
        let unreadable =
            |e: std::io::Error| crate::error_detail::with_detail(BACKUP_LIST_FAILED, format_args!("couldn't read the backups folder: {e}"));
        for entry in std::fs::read_dir(backups_dir).map_err(unreadable)? {
            let entry = entry.map_err(unreadable)?;
            let name = entry.file_name().to_string_lossy().into_owned();
            if entry.path().is_file() && is_pre_migration_backup(&name) {
                filenames.push(name);
            }
        }
    }
    if is_encrypted {
        filenames.retain(|f| budget_core::protection::keyfile::key_file_path_for(&backups_dir.join(f)).exists());
    }
    filenames.sort();
    filenames.reverse();
    Ok(filenames
        .into_iter()
        .map(|filename| {
            let path = backups_dir.join(&filename);
            let size_bytes = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
            let created_at = parse_backup_timestamp(&filename)
                .map(|t| t.format("%Y-%m-%d %H:%M").to_string())
                .unwrap_or_else(|| {
                    if is_pre_migration_backup(&filename) {
                        "Safety copy before update".into()
                    } else {
                        filename.clone()
                    }
                });
            BackupInfo {
                filename,
                created_at,
                size_bytes,
            }
        })
        .collect())
}

/// Restores `filename` by copying it into a **brand-new** file next to
/// `live_db_path` (never into `live_db_path` itself). Order of operations,
/// each a real safety gate:
/// 1. The chosen backup must open as a valid Vault Spend database and
///    survive a sanity read (`list_accounts`) — a corrupt/truncated
///    backup file is rejected before anything live is touched.
/// 2. The *current* live data is snapshotted first (via `create_backup`),
///    so restoring is itself reversible.
/// 3. The backup's content is copied into a freshly-named file (verified
///    against the source, with a couple of retries for transient write
///    interference — the same defense as `create_backup`).
///
/// Writing into `live_db_path` directly was the original design, and it
/// reliably produced a silently-empty database in real end-to-end testing
/// — `live_db_path` is a file the running app's own connection already
/// has open, and SQLite's online backup API explicitly documents the
/// *destination* of a backup as unsafe to touch from anywhere else while
/// the copy is in progress (see the `backup` module's own doc comment).
/// `create_backup`'s destinations never have this problem (always a
/// brand-new filename), which is why only this direction needed
/// reworking. The caller is responsible for pointing `config.json` at the
/// returned path (same as `relocate_data_file`) and telling the user to
/// restart — this function never touches the running connection.
pub fn restore_backup(store: &Store, backups_dir: &Path, copy_dir: Option<&Path>, filename: &str, live_db_path: &Path) -> Result<PathBuf, String> {
    restore_backup_with_key(
        store,
        backups_dir,
        copy_dir,
        filename,
        live_db_path,
        budget_core::store::DatabaseKey::Plaintext,
    )
}

/// Key-aware restore used for protected profiles. `source_key` belongs to the selected backup,
/// which can differ from the live store's key after a password change.
pub fn restore_backup_with_key(
    store: &Store,
    backups_dir: &Path,
    copy_dir: Option<&Path>,
    filename: &str,
    live_db_path: &Path,
    source_key: budget_core::store::DatabaseKey<'_>,
) -> Result<PathBuf, String> {
    if Path::new(filename).file_name().and_then(|n| n.to_str()) != Some(filename) || !is_our_backup_filename(filename) {
        return Err("Choose a listed backup filename.".into());
    }
    let backup_path = backups_dir.join(filename);
    if !backup_path.exists() {
        return Err(format!("backup \"{filename}\" not found"));
    }

    // A zero-byte file would otherwise open "successfully": `Store::open` heals it into a valid but
    // empty database, and restoring that would silently replace the person's data with nothing.
    let backup_size = std::fs::metadata(&backup_path)
        .map_err(|e| crate::error_detail::with_detail(RESTORE_FAILED, format_args!("couldn't read the backup's size: {e}")))?;
    if backup_size.len() == 0 {
        return Err(RESTORE_EMPTY_BACKUP.to_string());
    }

    let today = chrono::Local::now().date_naive();
    // Opening a Store runs migrations. Preserve an upgrade safety copy in its original format
    // by migrating only an owned working copy, never the recovery source itself.
    let working = if is_pre_migration_backup(filename) {
        Some(
            MigrationRestoreSource::create(&backup_path)
                .map_err(|e| crate::error_detail::with_detail(RESTORE_FAILED, format_args!("couldn't prepare the safety copy for restoring: {e}")))?,
        )
    } else {
        None
    };
    let source_path = working.as_ref().map(|w| w.path.as_path()).unwrap_or(&backup_path);
    let restore_failed = |e: String| crate::error_detail::with_detail(RESTORE_FAILED, format_args!("couldn't read the backup to restore it: {e}"));
    let source = Store::open_with_key(source_path, source_key).map_err(|e| restore_failed(e.to_string()))?;
    source.list_accounts(today).map_err(|e| restore_failed(e.to_string()))?;

    let restored_dir = live_db_path.parent().unwrap_or(Path::new("."));
    let mut restored_path;
    let mut n = 1;
    loop {
        let suffix = if n == 1 { String::new() } else { format!("-{n}") };
        restored_path = restored_dir.join(format!("vaultspend-restored-{}{suffix}.db", chrono::Local::now().format("%Y%m%d-%H%M%S")));
        if !restored_path.exists() {
            break;
        }
        n += 1;
    }

    // Extract the chosen backup's data into its own file *before* taking
    // the live database's own safety snapshot below. That snapshot's
    // retention pruning (see `create_backup` -> `prune_to_disk`) can
    // delete the oldest backup on disk — and if `backup_path` (the file
    // being restored *from*) happens to be that oldest one, re-opening it
    // afterward would silently hand back a fresh, empty database instead
    // of erroring (see `verify_backup`'s doc comment), and this function
    // would report a successful restore of nothing. Finishing the actual
    // extraction — reading `source` into `restored_path` — before pruning
    // ever runs means `backup_path`'s later fate can't affect this restore.
    const MAX_ATTEMPTS: u32 = 3;
    let mut last_error = String::new();
    let mut restored = false;
    for attempt in 1..=MAX_ATTEMPTS {
        let _ = std::fs::remove_file(&restored_path);
        if let Err(e) = source.backup_to(&restored_path) {
            let _ = std::fs::remove_file(&restored_path);
            return Err(restore_failed(e.to_string()));
        }
        corrupt_failpoint("restore_corrupt_copy", &restored_path);
        match verify_backup(&source, &restored_path) {
            Ok(()) => {
                restored = true;
                break;
            }
            Err(e) => {
                last_error = e;
                if attempt < MAX_ATTEMPTS {
                    std::thread::sleep(std::time::Duration::from_millis(200));
                }
            }
        }
    }
    if !restored {
        let _ = std::fs::remove_file(&restored_path);
        return Err(crate::error_detail::with_detail(
            RESTORE_NOT_VERIFIED,
            format_args!("restore did not verify after {MAX_ATTEMPTS} attempts: {last_error}"),
        ));
    }

    // Now that the restore itself is durably complete, snapshot the
    // current live data too — so switching to `restored_path` is itself
    // reversible. A failure here fails the whole operation (the "restore
    // is reversible" guarantee wasn't met) and `restored_path` is removed, since nothing
    // switches to it.
    if let Err(e) = create_backup(store, live_db_path, backups_dir, copy_dir, chrono::Local::now().naive_local()) {
        let _ = std::fs::remove_file(&restored_path);
        return Err(crate::error_detail::with_detail(RESTORE_SAFETY_BACKUP_FAILED, e));
    }

    Ok(restored_path)
}

/// Where backups for a given live database path live — a `backups` subfolder right next to it (so
/// they follow a relocated data file too), split further into `backups/protected/` for an
/// encrypted profile so a converted backup can keep its original filename without colliding with
/// the plaintext original sitting in the plain `backups/` folder (Phase C, Task 5).
pub fn backups_dir_for(live_db_path: &Path, is_encrypted: bool) -> PathBuf {
    let base = live_db_path
        .parent()
        .map(|p| p.join("backups"))
        .unwrap_or_else(|| PathBuf::from("backups"));
    if is_encrypted {
        base.join("protected")
    } else {
        base
    }
}

struct MigrationRestoreSource {
    directory: PathBuf,
    path: PathBuf,
}

impl MigrationRestoreSource {
    fn create(source: &Path) -> Result<Self, String> {
        // Published safety snapshots are closed databases. Refuse an externally opened/modified
        // source with journal data rather than copying a main file without its pending writes.
        for suffix in ["-wal", "-journal"] {
            let sidecar = PathBuf::from(format!("{}{suffix}", source.display()));
            if std::fs::metadata(sidecar).is_ok_and(|m| m.len() > 0) {
                return Err("The upgrade safety copy is in use. Close it before restoring.".into());
            }
        }
        let nonce = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let directory = source
            .parent()
            .unwrap_or(Path::new("."))
            .join(format!(".historical-restore-{}-{nonce}", std::process::id()));
        std::fs::create_dir(&directory).map_err(|e| e.to_string())?;
        let working = Self {
            path: directory.join("source.db"),
            directory,
        };
        // Written before any financial bytes, so a killed restore remains discoverable by the
        // explicit plaintext-leftover cleanup after a later protection conversion.
        std::fs::write(working.directory.join(".vaultspend-restore-owner"), b"historical-restore-v1").map_err(|e| e.to_string())?;
        std::fs::copy(source, &working.path).map_err(|e| e.to_string())?;
        if !files_identical(source, &working.path).map_err(|e| e.to_string())? {
            return Err("The restore working copy did not match the safety copy.".into());
        }
        let source_key = budget_core::protection::keyfile::key_file_path_for(source);
        if source_key.exists() {
            std::fs::copy(source_key, budget_core::protection::keyfile::key_file_path_for(&working.path)).map_err(|e| e.to_string())?;
        }
        Ok(working)
    }
}

impl Drop for MigrationRestoreSource {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.directory);
    }
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod sync_backup_tests {
    use super::*;

    #[test]
    fn backups_before_a_sync_do_not_push_out_the_others_or_replace_the_daily_one() {
        let dir = std::env::temp_dir().join(format!("sync-backup-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let (db, backups) = (dir.join("vaultspend.db"), dir.join("backups"));
        let store = Store::open(&db).unwrap();
        let start: NaiveDateTime = "2026-12-09T08:00:00".parse().unwrap();
        let daily = create_backup(&store, &db, &backups, None, start).unwrap();
        let made: Vec<String> = (0..7)
            .map(|i| create_sync_backup(&store, &db, &backups, start + chrono::Duration::hours(20 + i / 2)).unwrap())
            .collect();
        let kept = list_backup_filenames(&backups).unwrap();
        assert!(kept.contains(&daily));
        assert_eq!(kept.len(), 1 + KEEP_SYNC);
        assert!(made[2..].iter().all(|name| kept.contains(name)), "the newest are kept: {made:?} {kept:?}");
        assert!(made
            .iter()
            .all(|name| is_our_backup_filename(name) && parse_backup_timestamp(name).is_some()));
        assert!(
            backup_is_due(&backups, start + chrono::Duration::hours(25)).unwrap(),
            "the daily backup still runs"
        );
    }
}
