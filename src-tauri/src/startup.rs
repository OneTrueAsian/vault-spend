//! What happens between "the window opened" and "a profile is open": deciding which data file to
//! open, refusing with a reason the person can act on instead of quietly opening something else, and
//! the work that follows every successful open. Design: plan v2 sections 4.4 and 4.13.
use crate::commands::{AppState, AppStateHandle};
use crate::config;
use crate::device_settings::{DeviceSettingsStore, LegacyProfileSettings};
use crate::maintenance::MaintenanceSummary;
use crate::profiles;
use crate::runtime::{AppRuntime, RuntimeStatus};
use budget_core::store::Store;
use chrono::NaiveDateTime;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub struct OpenedProfile {
    pub state: AppState,
    pub db_path: PathBuf,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LaunchErrorKind {
    /// `profiles.json` exists and cannot be read.
    RegistryUnreadable,
    /// `config.json` exists and cannot be read.
    LocationUnreadable,
    /// `config.json` names a data file that is not there.
    DataFileMissing,
    /// The data file is there and cannot be opened.
    DataFileUnreadable,
    /// An interrupted password-protection change (Phase C, Task 5) left a journal that could not
    /// be read, so it is unsafe to guess whether the change committed.
    ProtectionJournalUnreadable,
}

/// A profile the person can open instead, when the one they wanted will not open.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LaunchProfile {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LaunchError {
    pub kind: LaunchErrorKind,
    /// A plain sentence for the person.
    pub message: String,
    /// The technical reason, behind a "details" disclosure.
    pub details: String,
    pub db_path: Option<String>,
    pub can_restore_registry: bool,
    pub other_profiles: Vec<LaunchProfile>,
}

/// Registered profiles, other than `except`, whose data files exist.
fn other_profiles(registered: &[profiles::RegisteredProfile], except: Option<&Path>) -> Vec<LaunchProfile> {
    registered
        .iter()
        .filter(|p| p.db_path.exists() && Some(p.db_path.as_path()) != except)
        .map(|p| LaunchProfile {
            id: p.id.clone(),
            name: p.name.clone(),
        })
        .collect()
}

/// The start of the reason the core gives when the safety copy taken before an upgrade cannot be made.
const SAFETY_COPY_FAILURE: &str = "could not make the safety copy it needs before upgrading";

/// Opens the data file `config.json` and the profile list point at, or says why it cannot. A fresh
/// install (no `config.json`, no `vaultspend.db`) creates and opens a new default database, exactly
/// as before. Nothing here ever opens a different file than the one that was asked for.
pub fn open_from_disk(config_path: &Path, default_dir: &Path) -> Result<OpenedProfile, LaunchError> {
    let registered = profiles::registered_profiles_strict(config_path).map_err(|problem| LaunchError {
        kind: LaunchErrorKind::RegistryUnreadable,
        message: "Vault Spend can't read its list of profiles. Your data files have not been changed.".to_string(),
        details: problem.reason,
        db_path: None,
        can_restore_registry: problem.backup_available,
        other_profiles: Vec::new(),
    })?;

    let db_path = match config::read_location_strict(config_path) {
        Err(reason) => {
            return Err(LaunchError {
                kind: LaunchErrorKind::LocationUnreadable,
                message: "Vault Spend can't read the note that says where your data file is kept. Your data file has not been changed.".to_string(),
                details: reason,
                db_path: None,
                can_restore_registry: false,
                other_profiles: other_profiles(&registered, None),
            });
        }
        Ok(Some(configured)) if !configured.exists() => {
            return Err(LaunchError {
                kind: LaunchErrorKind::DataFileMissing,
                message: format!(
                    "Vault Spend looked for your data file at {} and it isn't there. It may have been moved or deleted, or a removable drive may be disconnected.",
                    configured.display()
                ),
                details: configured.display().to_string(),
                db_path: Some(configured.display().to_string()),
                can_restore_registry: false,
                other_profiles: other_profiles(&registered, Some(&configured)),
            });
        }
        Ok(Some(configured)) => configured,
        Ok(None) => default_dir.join(config::DB_FILENAME),
    };

    match AppState::open(&db_path) {
        Ok(state) => Ok(OpenedProfile { state, db_path }),
        Err(reason) => Err(LaunchError {
            kind: LaunchErrorKind::DataFileUnreadable,
            message: if reason.contains(SAFETY_COPY_FAILURE) {
                format!(
                    "Vault Spend couldn't upgrade your data file at {} because it could not make a safety copy first. Your data has not been changed. Check that the folder holding your data file can be written to, then try again.",
                    db_path.display()
                )
            } else {
                format!(
                    "Vault Spend couldn't open your data file at {}. The file may be damaged, or it may not be a Vault Spend data file. It has not been changed.",
                    db_path.display()
                )
            },
            details: reason,
            db_path: Some(db_path.display().to_string()),
            can_restore_registry: false,
            other_profiles: other_profiles(&registered, Some(&db_path)),
        }),
    }
}

/// Opens the registered profile `id` (from the launch error screen) and points `config.json` at it.
/// Returns its name. Refuses an unknown id, a missing file and a profile list that cannot be read.
pub fn open_registered_profile(config_path: &Path, id: &str) -> Result<(String, OpenedProfile), String> {
    let registered = profiles::registered_profiles_strict(config_path)
        .map_err(|problem| format!("Vault Spend can't read its list of profiles: {}", problem.reason))?;
    let target = registered
        .into_iter()
        .find(|p| p.id == id)
        .ok_or_else(|| "That profile no longer exists.".to_string())?;
    crate::open_timing::mark("registry_reread");
    if !target.db_path.exists() {
        return Err(format!(
            "{}'s data file wasn't found at {} — was it moved, or is a removable drive disconnected?",
            target.name,
            target.db_path.display()
        ));
    }
    crate::open_timing::mark("check_data_file");
    let state = AppState::open(&target.db_path).map_err(|e| format!("Couldn't open {}: {e}", target.name))?;
    crate::open_timing::mark("open_database");
    config::write_db_location_config(config_path, &target.db_path).map_err(|e| e.to_string())?;
    crate::open_timing::mark("write_config");
    Ok((
        target.name,
        OpenedProfile {
            state,
            db_path: target.db_path,
        },
    ))
}

/// Opens a data file the person found with a file picker, and remembers it: `config.json` points at
/// it, and the profile entry that used `previous` (the file that was missing) follows it there. The
/// file is checked before anything is written, so a wrong pick changes nothing.
pub fn locate_data_file_at(config_path: &Path, previous: Option<&Path>, picked: &Path) -> Result<OpenedProfile, String> {
    if !picked.exists() {
        return Err(format!("{} doesn't exist.", picked.display()));
    }
    budget_core::store::looks_like_a_vault_spend_database(picked)?;
    let state = AppState::open(picked).map_err(|e| format!("Couldn't open {} as a Vault Spend data file: {e}", picked.display()))?;
    config::write_db_location_config(config_path, picked).map_err(|e| e.to_string())?;
    if let Some(previous) = previous {
        profiles::update_active_db_path(config_path, previous, picked)?;
    }
    Ok(OpenedProfile {
        state,
        db_path: picked.to_path_buf(),
    })
}

/// Starts over with a new, empty data file after the one that was asked for could not be used. The new
/// file gets its own folder under `profiles/` (so its backups never mix with another profile's), and
/// nothing about the old file is touched or deleted. `config.json`, and the profile entry that used
/// `previous`, follow the new file.
pub fn start_new_data_file_at(config_path: &Path, default_dir: &Path, previous: Option<&Path>, now: NaiveDateTime) -> Result<OpenedProfile, String> {
    let stamp = now.format("%Y%m%d-%H%M%S").to_string();
    let profiles_dir = default_dir.join("profiles");
    let mut folder = profiles_dir.join(format!("started-{stamp}"));
    let mut n = 2;
    while folder.exists() {
        folder = profiles_dir.join(format!("started-{stamp}-{n}"));
        n += 1;
    }
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let db_path = folder.join(config::DB_FILENAME);
    let outcome = AppState::open(&db_path)
        .map_err(|e| format!("Couldn't create a new data file at {}: {e}", db_path.display()))
        .and_then(|state| {
            config::write_db_location_config(config_path, &db_path).map_err(|e| e.to_string())?;
            if let Some(previous) = previous {
                profiles::update_active_db_path(config_path, previous, &db_path)?;
            }
            Ok(state)
        });
    match outcome {
        Ok(state) => Ok(OpenedProfile { state, db_path }),
        Err(e) => {
            // The state was dropped with the failed closure, so the new folder can go.
            let _ = std::fs::remove_dir_all(&folder);
            Err(e)
        }
    }
}

/// Starts over without the profile list, and only when it really is unreadable: a readable list is
/// never set aside. The profiles' data files are not touched; they can be added back from Settings.
pub fn start_new_profile_list_at(config_path: &Path) -> Result<(), String> {
    if profiles::registered_profiles_strict(config_path).is_ok() {
        return Err("The profile list isn't damaged, so there is nothing to start over from.".to_string());
    }
    profiles::set_aside_registry(config_path)
}

/// The work that follows every successful open of a profile's data file: take over the settings that
/// used to live in the database (once), the month/day housekeeping, then the automatic backup when
/// one is due, mirrored to this profile's second folder. Best effort: a failure here never blocks
/// using the app. Returns what the housekeeping did; the caller keeps it on the runtime for the page.
#[must_use = "the page shows this once the profile is open: hand it to AppRuntime::set_notice"]
pub fn after_profile_opened(
    config_path: &Path,
    db_path: &Path,
    store: &Store,
    device: &DeviceSettingsStore,
    now: NaiveDateTime,
) -> MaintenanceSummary {
    // A file in use again is nobody's leftover, whatever was recorded about it.
    if !device.snapshot().left_behind.is_empty() {
        if let Err(error) = device.update(|settings| settings.forget_left_behind(db_path)) {
            eprintln!("couldn't update the record of files left behind: {error}");
        }
    }
    if let Err(error) = profiles::require_record_for(config_path, db_path) {
        eprintln!("couldn't update the profile list: {error}");
    }
    // A phone's copy from the computer refuses changes, and the computer keeps its own backups.
    if store.view_only_since().ok().flatten().is_some() {
        if crate::background::refresh_reminder_index(config_path, db_path, store, device, now.date()).is_err() {
            eprintln!("Could not refresh bill reminders after opening the profile.");
        }
        return MaintenanceSummary::default();
    }
    let profile_id = profiles::profile_id_for(config_path, db_path);
    take_over_legacy_settings(&profile_id, store, device);
    crate::open_timing::mark("takeover_settings");
    // Before the backup, so the copy taken on open already includes this month's roll-forward.
    let summary = crate::maintenance::run_open_profile_maintenance(store, now.date());
    crate::open_timing::mark("housekeeping");
    if crate::background::refresh_reminder_index(config_path, db_path, store, device, now.date()).is_err() {
        eprintln!("Could not refresh bill reminders after opening the profile.");
    }
    crate::open_timing::mark("reminders");
    let copy_dir = device.snapshot().backup_mirror_dir(&profile_id).map(PathBuf::from);
    crate::open_timing::note_bool("mirror_folder_set", copy_dir.is_some());
    let backups_dir = crate::backups::backups_dir_for(db_path, store.is_encrypted());
    // Only the local backup is made here. A second folder can be on a drive that is slow to wake, and
    // opening the profile must not wait for it: that copy is made in the background.
    match crate::backups::create_backup_if_due_copy_later(store, db_path, &backups_dir, copy_dir.as_deref(), now) {
        Ok(Some(second_copy)) => second_copy.start_in_background(),
        // Nothing due: finish the last copy if the app closed before it was done.
        Ok(None) => crate::backups::retry_unfinished_copy(&backups_dir, copy_dir.as_deref()),
        Err(e) => {
            eprintln!("automatic backup failed (continuing anyway): {e}");
            crate::open_timing::note_bool("backup_failed", true);
        }
    }
    crate::open_timing::mark("backup_done");
    summary
}

fn take_over_legacy_settings(profile_id: &str, store: &Store, device: &DeviceSettingsStore) {
    let (background, copy_dir) = match (store.get_background_settings(), store.get_backup_copy_dir()) {
        (Ok(background), Ok(copy_dir)) => (background, copy_dir),
        (Err(e), _) | (_, Err(e)) => {
            eprintln!("couldn't read this profile's old settings (continuing anyway): {e}");
            return;
        }
    };
    let legacy = LegacyProfileSettings {
        tray_enabled: background.tray_enabled,
        autostart_enabled: background.autostart_enabled,
        backup_copy_dir: copy_dir,
    };
    if let Err(e) = device.update(|settings| {
        settings.take_over_from_profile(profile_id, &legacy);
    }) {
        eprintln!("{e} (continuing anyway)");
    }
}

/// Managed by Tauri: the folder startup resolves against, and the reason no profile is open, if any.
pub struct LaunchStatus {
    pub default_dir: PathBuf,
    error: Mutex<Option<LaunchError>>,
}

impl LaunchStatus {
    pub fn new(default_dir: PathBuf) -> Self {
        LaunchStatus {
            default_dir,
            error: Mutex::new(None),
        }
    }

    pub fn set_error(&self, error: LaunchError) {
        *self.error.lock().unwrap_or_else(|e| e.into_inner()) = Some(error);
    }

    pub fn clear(&self) {
        *self.error.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }

    pub fn error(&self) -> Option<LaunchError> {
        self.error.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SelectorEntry {
    pub id: String,
    pub name: String,
    pub icon_key: Option<String>,
    pub is_password_protected: bool,
}

/// What the page renders.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum StartupState {
    Open,
    Selector {
        profiles: Vec<SelectorEntry>,
        last_used_id: Option<String>,
        /// Why the page is here, when something had to close a profile (`AppRuntime::gate_notice`).
        #[serde(skip_serializing_if = "Option::is_none")]
        notice: Option<String>,
    },
    Locked {
        profile_id: String,
        profile_name: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        notice: Option<String>,
    },
    /// `profiles.json` exists and parses, but lists no profiles — distinct from no file at all
    /// (which stays `Open`/`Error` via `startup_state` below). Never silently opens or invents a
    /// Default profile; the frontend's escape is "Create a profile."
    EmptyRegistry,
    Error {
        error: LaunchError,
    },
}

pub fn startup_state(runtime: &AppRuntime, status: &LaunchStatus) -> StartupState {
    if runtime.is_open() {
        return StartupState::Open;
    }
    // Not reachable in Phase B: with nothing open, startup always recorded why.
    let error = status.error().unwrap_or_else(|| LaunchError {
        kind: LaunchErrorKind::DataFileUnreadable,
        message: "No profile is open.".to_string(),
        details: String::new(),
        db_path: None,
        can_restore_registry: false,
        other_profiles: Vec::new(),
    });
    StartupState::Error { error }
}

/// Chooses between the five states. `registered` is read fresh every call (cheap — it is just a
/// `profiles.json` read) rather than cached, because the registry can change between calls (a
/// profile created, deleted or protected) while nothing is open.
pub fn startup_state_for_registry(config_path: &Path, runtime: &AppRuntime, status: &LaunchStatus, last_used_id: Option<&str>) -> StartupState {
    if runtime.is_open() {
        return StartupState::Open;
    }
    if let RuntimeStatus::Locked { profile_id } = runtime.status() {
        let name = profiles::registered_profiles_strict(config_path)
            .ok()
            .and_then(|list| list.into_iter().find(|p| p.id == profile_id).map(|p| p.name))
            .unwrap_or_else(|| profile_id.clone());
        return StartupState::Locked {
            profile_id,
            profile_name: name,
            notice: runtime.gate_notice(),
        };
    }
    if !profiles::registry_file_exists(config_path) {
        return startup_state(runtime, status); // no registry at all: unchanged, direct default open (or its existing error path)
    }
    let registered = match profiles::registered_profiles_strict(config_path) {
        Ok(list) => list,
        Err(_) => return startup_state(runtime, status), // an unreadable registry is the existing RegistryUnreadable error path
    };
    if registered.is_empty() {
        return StartupState::EmptyRegistry;
    }
    let last_used_id = last_used_id.filter(|id| registered.iter().any(|p| &p.id == id)).map(str::to_string);
    StartupState::Selector {
        profiles: registered
            .into_iter()
            .map(|p| SelectorEntry {
                id: p.id,
                name: p.name,
                icon_key: p.icon_key,
                is_password_protected: p.protection.is_some(),
            })
            .collect(),
        last_used_id,
        notice: runtime.gate_notice(),
    }
}

/// Makes `opened` the live profile: settles this computer's settings and any due backup, hands the
/// connection to the runtime, records the new location, and brings the tray up when this computer's
/// settings ask for it. The one place a profile becomes live at launch and after a recovery.
pub fn activate(app: &tauri::AppHandle, opened: OpenedProfile) {
    use tauri::Manager;
    let runtime = app.state::<AppStateHandle>();
    let paths = app.state::<config::AppPaths>();
    let device = app.state::<DeviceSettingsStore>();
    let status = app.state::<LaunchStatus>();

    let summary = after_profile_opened(
        &paths.config_path,
        &opened.db_path,
        &opened.state.store,
        &device,
        chrono::Local::now().naive_local(),
    );
    *paths.db_path.lock().unwrap_or_else(|e| e.into_inner()) = opened.db_path;
    paths.bump_generation();
    runtime.install(opened.state);
    runtime.set_notice(summary);
    status.clear();
    crate::open_timing::mark("install_runtime");
    crate::auto_lock::arm_current_profile(app);
    crate::open_timing::mark("arm_auto_lock");
    crate::background::sync_tray_with_settings(app);
    crate::open_timing::mark("tray_sync");
}

/// Ends every review held in memory (holding import previews and the statement review, with the
/// statement's text) when the profile locks, unlocks or changes: none of them may outlive it.
fn end_open_reviews(holdings: Option<&crate::holding_import::Sessions>, statements: Option<&crate::statement_review::Sessions>) {
    if let Some(sessions) = holdings {
        if let Ok(mut cache) = sessions.0.lock() {
            cache.clear();
        }
    }
    if let Some(sessions) = statements {
        sessions.clear();
    }
}

/// Tells the frontend the coarse startup state changed, for a transition that does not happen
/// during the normal launch fetch (manual lock, unlock, an in-app select, enabling protection).
/// `StartupGate` subscribes to this before its own initial fetch (Task 7's header explains why that
/// ordering matters). Takes only `app` and derives everything else from it, the same way `activate`
/// above does — so a caller never needs to thread `device`/`status` through just for this.
pub fn broadcast_state(app: &tauri::AppHandle) {
    use tauri::{Emitter, Manager};
    end_open_reviews(
        app.try_state::<crate::holding_import::Sessions>().as_deref(),
        app.try_state::<crate::statement_review::Sessions>().as_deref(),
    );
    let paths = app.state::<config::AppPaths>();
    let runtime = app.state::<AppStateHandle>();
    let status = app.state::<LaunchStatus>();
    let device = app.state::<DeviceSettingsStore>();
    let state = startup_state_for_registry(&paths.config_path, &runtime, &status, device.snapshot().last_used_profile_id.as_deref());
    let _ = app.emit("profile-lock-state-changed", state);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::device_settings::DEVICE_SETTINGS_FILENAME;
    use crate::runtime::AppRuntime;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("vaultspend-startup-test-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn make_database(path: &Path) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        drop(AppState::open(path).unwrap());
    }

    fn expect_error(result: Result<OpenedProfile, LaunchError>) -> LaunchError {
        match result {
            Err(error) => error,
            Ok(_) => panic!("expected a launch error"),
        }
    }

    fn write_registry(dir: &Path, entries: &[(&str, &str, PathBuf)]) {
        let profiles: Vec<serde_json::Value> = entries
            .iter()
            .map(|(id, name, db)| serde_json::json!({ "id": id, "name": name, "db_path": db.to_string_lossy(), "icon_key": null }))
            .collect();
        std::fs::write(dir.join("profiles.json"), serde_json::json!({ "profiles": profiles }).to_string()).unwrap();
    }

    fn now() -> NaiveDateTime {
        chrono::NaiveDate::from_ymd_opt(2026, 9, 21).unwrap().and_hms_opt(9, 0, 0).unwrap()
    }

    // ---- open_from_disk ----

    #[test]
    fn a_fresh_folder_opens_a_new_default_database() {
        let dir = temp_dir("fresh");

        let opened = open_from_disk(&dir.join("config.json"), &dir).expect("a fresh install opens straight in");

        assert_eq!(opened.db_path, dir.join("vaultspend.db"));
        assert!(dir.join("vaultspend.db").exists());
    }

    #[test]
    fn the_configured_data_file_is_the_one_that_opens() {
        let dir = temp_dir("configured");
        let elsewhere = dir.join("elsewhere").join("moved.db");
        make_database(&elsewhere);
        config::write_db_location_config(&dir.join("config.json"), &elsewhere).unwrap();

        let opened = open_from_disk(&dir.join("config.json"), &dir).ok().unwrap();

        assert_eq!(opened.db_path, elsewhere);
        assert!(!dir.join("vaultspend.db").exists(), "the default file must not be created as well");
    }

    #[test]
    fn a_configured_file_that_is_gone_is_an_error_naming_it_and_never_the_default() {
        let dir = temp_dir("gone");
        make_database(&dir.join("vaultspend.db")); // a perfectly good default that must NOT be used instead
        let gone = dir.join("removable").join("vaultspend.db");
        config::write_db_location_config(&dir.join("config.json"), &gone).unwrap();

        let error = expect_error(open_from_disk(&dir.join("config.json"), &dir));

        assert_eq!(error.kind, LaunchErrorKind::DataFileMissing);
        assert_eq!(error.db_path, Some(gone.display().to_string()));
        assert!(error.message.contains(&gone.display().to_string()), "{}", error.message);
        assert!(!gone.exists(), "nothing may be created in its place");
    }

    #[test]
    fn a_damaged_data_file_is_an_error_and_is_left_untouched() {
        let dir = temp_dir("damaged-db");
        std::fs::write(dir.join("vaultspend.db"), b"this is not a database").unwrap();

        let error = expect_error(open_from_disk(&dir.join("config.json"), &dir));

        assert_eq!(error.kind, LaunchErrorKind::DataFileUnreadable);
        assert!(!error.details.is_empty());
        assert_eq!(std::fs::read(dir.join("vaultspend.db")).unwrap(), b"this is not a database");
    }

    #[test]
    fn a_failed_upgrade_safety_copy_is_explained_instead_of_calling_the_file_damaged() {
        let dir = temp_dir("safety-copy-denied");
        let db = dir.join("vaultspend.db");
        make_database(&db);
        {
            // The shape a database had before historical account moves existed.
            let conn = rusqlite::Connection::open(&db).unwrap();
            conn.execute_batch(
                "DROP TRIGGER IF EXISTS trg_tx_revision_insert; DROP TRIGGER IF EXISTS trg_tx_revision_update; DROP TRIGGER IF EXISTS trg_tx_revision_delete;
                 DROP TRIGGER IF EXISTS trg_resets_untracked_insert; DROP TRIGGER IF EXISTS trg_resets_untracked_update; DROP TRIGGER IF EXISTS trg_resets_untracked_delete;
                 DROP INDEX IF EXISTS idx_balance_resets_account_effective; DROP INDEX IF EXISTS idx_balance_versions_reset; DROP INDEX IF EXISTS idx_balance_versions_parent;
                 DROP INDEX IF EXISTS idx_balance_versions_account; DROP INDEX IF EXISTS idx_version_contributions_transaction;
                 DROP TABLE IF EXISTS balance_version_contributions; DROP TABLE IF EXISTS balance_reset_versions; DROP TABLE IF EXISTS account_move_operations;
                 DROP TABLE IF EXISTS financial_revision_counter; DROP TABLE IF EXISTS checkpoint_write_guard; DROP TABLE IF EXISTS transaction_tombstones;
                 DROP TABLE IF EXISTS schema_features;
                 ALTER TABLE balance_resets DROP COLUMN effective_from; ALTER TABLE balance_resets DROP COLUMN current_version_id;
                 ALTER TABLE transactions DROP COLUMN financial_revision;",
            )
            .unwrap();
        }
        // A file where the backups folder has to go, so the safety copy cannot be made.
        std::fs::write(dir.join("backups"), b"in the way").unwrap();
        let before = std::fs::read(&db).unwrap();

        let error = expect_error(open_from_disk(&dir.join("config.json"), &dir));

        assert_eq!(error.kind, LaunchErrorKind::DataFileUnreadable);
        assert!(error.message.contains("safety copy"), "{}", error.message);
        assert!(!error.message.contains("damaged"), "{}", error.message);
        assert!(error.message.contains("has not been changed"), "{}", error.message);
        assert_eq!(std::fs::read(&db).unwrap(), before, "the data file is untouched");
    }

    #[test]
    fn a_damaged_config_file_is_an_error_and_opens_nothing() {
        let dir = temp_dir("damaged-config");
        std::fs::write(dir.join("config.json"), b"{ not json").unwrap();

        let error = expect_error(open_from_disk(&dir.join("config.json"), &dir));

        assert_eq!(error.kind, LaunchErrorKind::LocationUnreadable);
        assert_eq!(error.db_path, None);
        assert!(!dir.join("vaultspend.db").exists(), "no blank database may be started instead");
    }

    #[test]
    fn a_damaged_profile_list_is_an_error_that_says_whether_the_previous_one_can_come_back() {
        let dir = temp_dir("damaged-registry");
        std::fs::write(dir.join("profiles.json"), b"garbage").unwrap();

        let without_backup = expect_error(open_from_disk(&dir.join("config.json"), &dir));
        assert_eq!(without_backup.kind, LaunchErrorKind::RegistryUnreadable);
        assert!(!without_backup.can_restore_registry);
        assert!(!dir.join("vaultspend.db").exists());

        write_registry(&dir, &[("default", "Default", dir.join("vaultspend.db"))]);
        std::fs::rename(dir.join("profiles.json"), dir.join("profiles.json.bak")).unwrap();
        std::fs::write(dir.join("profiles.json"), b"garbage").unwrap();
        let with_backup = expect_error(open_from_disk(&dir.join("config.json"), &dir));
        assert!(with_backup.can_restore_registry);
    }

    #[test]
    fn other_profiles_whose_files_exist_are_offered_when_the_data_file_is_missing() {
        let dir = temp_dir("others");
        let gone = dir.join("gone.db");
        let second = dir.join("profiles").join("second").join("vaultspend.db");
        let third = dir.join("profiles").join("third").join("vaultspend.db"); // registered, file missing
        make_database(&second);
        write_registry(
            &dir,
            &[
                ("default", "Default", gone.clone()),
                ("second", "Second", second.clone()),
                ("third", "Third", third.clone()),
            ],
        );
        config::write_db_location_config(&dir.join("config.json"), &gone).unwrap();

        let error = expect_error(open_from_disk(&dir.join("config.json"), &dir));

        assert_eq!(
            error.other_profiles,
            vec![LaunchProfile {
                id: "second".to_string(),
                name: "Second".to_string()
            }]
        );
    }

    // ---- open_registered_profile ----

    #[test]
    fn opening_a_registered_profile_points_the_config_at_it() {
        let dir = temp_dir("open-registered");
        let alpha = dir.join("alpha").join("vaultspend.db");
        make_database(&alpha);
        write_registry(&dir, &[("alpha", "Alpha", alpha.clone())]);

        let (name, opened) = open_registered_profile(&dir.join("config.json"), "alpha").ok().unwrap();

        assert_eq!(name, "Alpha");
        assert_eq!(opened.db_path, alpha);
        assert_eq!(config::read_location_strict(&dir.join("config.json")).unwrap(), Some(alpha));
    }

    #[test]
    fn opening_a_registered_profile_refuses_an_unknown_id_a_missing_file_and_a_damaged_list() {
        let dir = temp_dir("open-registered-refuse");
        let missing = dir.join("missing.db");
        write_registry(&dir, &[("alpha", "Alpha", missing.clone())]);
        let config_path = dir.join("config.json");

        assert!(open_registered_profile(&config_path, "nobody").is_err());
        let error = open_registered_profile(&config_path, "alpha").err().unwrap();
        assert!(error.contains("Alpha") && error.contains("missing.db"), "{error}");
        assert!(!config_path.exists(), "a failed open must not touch config.json");

        std::fs::write(dir.join("profiles.json"), b"garbage").unwrap();
        assert!(open_registered_profile(&config_path, "alpha").is_err());
    }

    // ---- locate_data_file_at ----

    #[test]
    fn locating_a_data_file_points_the_config_and_the_profile_entry_at_it() {
        let dir = temp_dir("locate");
        let old = dir.join("old-drive").join("vaultspend.db");
        let found = dir.join("found").join("vaultspend.db");
        make_database(&found);
        write_registry(&dir, &[("default", "Default", old.clone())]);
        let config_path = dir.join("config.json");

        let opened = locate_data_file_at(&config_path, Some(&old), &found).ok().unwrap();

        assert_eq!(opened.db_path, found);
        assert_eq!(config::read_location_strict(&config_path).unwrap(), Some(found.clone()));
        assert_eq!(profiles::registered_profiles_strict(&config_path).unwrap()[0].db_path, found);
    }

    #[test]
    fn locating_refuses_a_missing_file_and_a_file_that_is_not_a_data_file() {
        let dir = temp_dir("locate-refuse");
        let config_path = dir.join("config.json");
        let text_file = dir.join("notes.txt");
        std::fs::write(&text_file, b"just some notes").unwrap();

        assert!(locate_data_file_at(&config_path, None, &dir.join("nope.db")).is_err());
        assert!(locate_data_file_at(&config_path, None, &text_file).is_err());
        assert!(!config_path.exists(), "a refused pick must not touch config.json");
    }

    // ---- after_profile_opened ----

    #[test]
    fn a_view_only_copy_gets_no_housekeeping_or_backup() {
        let dir = temp_dir("after-open-view-only");
        let source = Store::open(dir.join("source.db")).unwrap();
        let db_path = dir.join("vaultspend.db");
        source.export_phone_copy(&db_path).unwrap();
        let store = Store::open(&db_path).unwrap();
        let device = DeviceSettingsStore::load(dir.join(DEVICE_SETTINGS_FILENAME));

        let summary = after_profile_opened(&dir.join("config.json"), &db_path, &store, &device, now());

        assert_eq!(summary, Default::default());
        assert!(!crate::backups::backups_dir_for(&db_path, false).exists());
    }

    #[test]
    fn opening_a_profile_takes_over_the_old_settings_and_mirrors_the_due_backup() {
        let dir = temp_dir("after-open");
        let db_path = dir.join("vaultspend.db");
        let store = Store::open(&db_path).unwrap();
        let second = dir.join("second-copy");
        std::fs::create_dir_all(&second).unwrap();
        store.set_tray_enabled(true).unwrap();
        store.set_backup_copy_dir(Some(second.to_str().unwrap())).unwrap();
        let device = DeviceSettingsStore::load(dir.join(DEVICE_SETTINGS_FILENAME));

        let _ = after_profile_opened(&dir.join("config.json"), &db_path, &store, &device, now());

        let settings = device.snapshot();
        assert!(settings.tray_enabled);
        assert_eq!(settings.backup_mirror_dir("default"), Some(second.to_str().unwrap()));
        assert!(
            DeviceSettingsStore::load(dir.join(DEVICE_SETTINGS_FILENAME)).snapshot().tray_enabled,
            "saved to the file"
        );
        let backups = crate::backups::list_backups(&crate::backups::backups_dir_for(&db_path, false), false).unwrap();
        assert_eq!(backups.len(), 1, "a launch with no backup yet takes the automatic one");
        crate::backups::wait_for_background_copies();
        assert!(
            second
                .join(crate::backups::second_copy_name(
                    &crate::backups::backups_dir_for(&db_path, false),
                    &backups[0].filename
                ))
                .exists(),
            "and copies it to the second folder, in the background"
        );
    }

    #[test]
    fn opening_a_profile_runs_the_housekeeping_once_and_reports_it() {
        let dir = temp_dir("after-open-maintenance");
        let db_path = dir.join("vaultspend.db");
        let store = Store::open(&db_path).unwrap();
        let checking = store
            .get_or_create_account("Everyday Checking", budget_core::models::AccountType::Checking)
            .unwrap();
        store.set_account_starting_balance(checking, "1000.00".parse().unwrap()).unwrap();
        store
            .create_bucket("Car Insurance", None, None, None, Some("50.00".parse().unwrap()), None, None)
            .unwrap();
        let device = DeviceSettingsStore::load(dir.join(DEVICE_SETTINGS_FILENAME));

        let first = after_profile_opened(&dir.join("config.json"), &db_path, &store, &device, now());
        let second = after_profile_opened(&dir.join("config.json"), &db_path, &store, &device, now());

        assert_eq!(first.rolled.len(), 1, "the new month's rollover happens as part of opening");
        assert_eq!(first.contributions.len(), 1);
        assert_eq!(
            second,
            MaintenanceSummary::default(),
            "opening the same profile again the same month reports nothing"
        );
        assert_eq!(store.list_buckets().unwrap()[0].saved_amount, "50.00".parse().unwrap());
    }

    #[test]
    fn opening_the_same_profile_again_does_not_undo_a_change_made_here() {
        let dir = temp_dir("after-open-twice");
        let db_path = dir.join("vaultspend.db");
        let store = Store::open(&db_path).unwrap();
        store.set_tray_enabled(true).unwrap();
        let device = DeviceSettingsStore::load(dir.join(DEVICE_SETTINGS_FILENAME));
        let _ = after_profile_opened(&dir.join("config.json"), &db_path, &store, &device, now());
        device.update(|s| s.tray_enabled = false).unwrap();

        let _ = after_profile_opened(&dir.join("config.json"), &db_path, &store, &device, now());

        assert!(!device.snapshot().tray_enabled, "the database's old value must not come back");
    }

    #[test]
    fn a_data_file_opened_again_is_no_profiles_leftover() {
        let dir = temp_dir("after-open-forgets");
        let db_path = dir.join("vaultspend.db");
        let store = Store::open(&db_path).unwrap();
        let other = dir.join("other.db");
        make_database(&other);
        let device = DeviceSettingsStore::load(dir.join(DEVICE_SETTINGS_FILENAME));
        device
            .update(|s| {
                s.record_left_behind("first", &db_path);
                s.record_left_behind("second", &db_path);
                s.record_left_behind("second", &other);
            })
            .unwrap();

        let _ = after_profile_opened(&dir.join("config.json"), &db_path, &store, &device, now());

        let left = device.snapshot().left_behind;
        let other = other.to_string_lossy().into_owned();
        assert!(left["first"].data_files.is_empty() && left["first"].marks.is_empty());
        assert_eq!(left["second"].data_files.iter().collect::<Vec<_>>(), [&other]);
        assert_eq!(left["second"].marks.keys().collect::<Vec<_>>(), [&other]);
    }

    #[test]
    fn an_old_file_opened_again_is_no_longer_deleted_by_location() {
        let dir = temp_dir("after-open-earlier-version");
        let (former, protected) = (dir.join("vaultspend.db"), dir.join("vaultspend-protected.db"));
        make_database(&former);
        let config = dir.join("config.json");
        // As an earlier version wrote it: a replaced file and no record of it.
        std::fs::write(
            dir.join("profiles.json"),
            serde_json::json!({ "profiles": [{ "id": "first", "name": "Alex", "db_path": protected, "former_plaintext_path": former }] }).to_string(),
        )
        .unwrap();
        let store = Store::open(&former).unwrap();
        let device = DeviceSettingsStore::load(dir.join(DEVICE_SETTINGS_FILENAME));

        let _ = after_profile_opened(&config, &former, &store, &device, now());

        let origins = crate::protection::leftovers::origins_for(&config, &protected, "first", &device.snapshot())
            .unwrap()
            .unwrap();
        let listed = crate::protection::leftovers::list_for(&origins).unwrap();
        assert!(!listed.is_empty() && listed.iter().all(|e| !e.can_delete));
    }

    // ---- StartupState ----

    fn sample_error() -> LaunchError {
        LaunchError {
            kind: LaunchErrorKind::DataFileMissing,
            message: "It isn't there.".to_string(),
            details: "E:\\gone.db".to_string(),
            db_path: Some("E:\\gone.db".to_string()),
            can_restore_registry: false,
            other_profiles: vec![LaunchProfile {
                id: "second".to_string(),
                name: "Second".to_string(),
            }],
        }
    }

    #[test]
    fn the_startup_state_serializes_with_a_status_tag() {
        assert_eq!(serde_json::to_value(StartupState::Open).unwrap(), serde_json::json!({ "status": "open" }));

        let value = serde_json::to_value(StartupState::Error { error: sample_error() }).unwrap();

        assert_eq!(value["status"], "error");
        assert_eq!(value["error"]["kind"], "data_file_missing");
        assert_eq!(value["error"]["db_path"], "E:\\gone.db");
        assert_eq!(value["error"]["can_restore_registry"], false);
        assert_eq!(value["error"]["other_profiles"][0]["name"], "Second");
    }

    #[test]
    fn profile_ipc_serialization_matches_the_renderer_contract_fixture() {
        // Shared with profileContracts.test.ts: a Rust enum/field change cannot quietly drift
        // from the renderer's runtime checks. All paths/secrets here are inert fixture values.
        let fixture: serde_json::Value = serde_json::from_str(include_str!("../../core/tests/fixtures/profile_ipc.json")).unwrap();
        let mut states = vec![
            StartupState::Open,
            StartupState::EmptyRegistry,
            StartupState::Locked {
                profile_id: "alpha".into(),
                profile_name: "Avery".into(),
                notice: None,
            },
            StartupState::Selector {
                profiles: vec![
                    SelectorEntry {
                        id: "alpha".into(),
                        name: "Avery".into(),
                        icon_key: None,
                        is_password_protected: true,
                    },
                    SelectorEntry {
                        id: "beta".into(),
                        name: "Blair".into(),
                        icon_key: Some("cat".into()),
                        is_password_protected: false,
                    },
                ],
                last_used_id: Some("alpha".into()),
                notice: None,
            },
        ];
        for (kind, message, has_path, restore, other) in [
            (LaunchErrorKind::RegistryUnreadable, "Cannot read profiles.", false, true, false),
            (LaunchErrorKind::LocationUnreadable, "Cannot read location.", false, false, false),
            (LaunchErrorKind::DataFileMissing, "Data file is missing.", true, false, true),
            (LaunchErrorKind::DataFileUnreadable, "Cannot open data file.", true, false, false),
            (
                LaunchErrorKind::ProtectionJournalUnreadable,
                "Cannot read protection journal.",
                false,
                false,
                false,
            ),
        ] {
            states.push(StartupState::Error {
                error: LaunchError {
                    kind,
                    message: message.into(),
                    details: "Fixture details".into(),
                    db_path: has_path.then(|| "E:\\fixture\\vaultspend.db".into()),
                    can_restore_registry: restore,
                    other_profiles: if other {
                        vec![LaunchProfile {
                            id: "beta".into(),
                            name: "Blair".into(),
                        }]
                    } else {
                        vec![]
                    },
                },
            });
        }
        assert_eq!(serde_json::to_value(states).unwrap(), fixture["startup"]);
        let challenge = crate::protection::session::SetupChallenge {
            token: "inert-contract-token".into(),
            recovery_display: "0000-0000-0000-0000-0000-0000-0000".into(),
            challenge_group_indices: [0, 6],
        };
        assert_eq!(serde_json::to_value(&challenge).unwrap(), fixture["challenge"]);
        assert!(budget_core::protection::recovery::RecoveryCode::parse(&challenge.recovery_display).is_ok());
        use crate::protection::leftovers::{LeftoverEntry, LeftoverKind};
        let leftovers = vec![
            LeftoverEntry {
                path: "E:\\fixture\\original.db".into(),
                kind: LeftoverKind::OriginalDatabase,
                size_bytes: 4096,
                can_delete: true,
            },
            LeftoverEntry {
                path: "E:\\fixture\\backup.db".into(),
                kind: LeftoverKind::PlaintextBackup,
                size_bytes: 0,
                can_delete: true,
            },
            LeftoverEntry {
                path: "E:\\fixture\\mirror.db".into(),
                kind: LeftoverKind::MirroredPlaintextBackup,
                size_bytes: 8192,
                can_delete: true,
            },
        ];
        assert_eq!(serde_json::to_value(leftovers).unwrap(), fixture["leftovers"]);
    }

    #[test]
    fn the_startup_state_is_open_only_while_a_profile_is_open() {
        let dir = temp_dir("state");
        let runtime = AppRuntime::no_profile_open();
        let status = LaunchStatus::new(dir.clone());
        status.set_error(sample_error());

        assert_eq!(startup_state(&runtime, &status), StartupState::Error { error: sample_error() });

        runtime.install(AppState::open(dir.join("vaultspend.db")).unwrap());
        status.clear();
        assert_eq!(startup_state(&runtime, &status), StartupState::Open);
    }

    // ---- startup_state_for_registry (Phase C, Task 2) ----

    #[test]
    fn a_registry_with_one_profile_still_shows_the_selector_not_a_silent_open() {
        let dir = temp_dir("selector-one");
        write_registry(&dir, &[("default", "Default", dir.join("vaultspend.db"))]);
        let runtime = AppRuntime::no_profile_open();
        let status = LaunchStatus::new(dir.clone());

        let state = startup_state_for_registry(&dir.join("config.json"), &runtime, &status, None);

        match state {
            StartupState::Selector { profiles, .. } => assert_eq!(profiles.len(), 1),
            other => panic!("expected Selector, got {other:?}"),
        }
    }

    #[test]
    fn a_profiles_icon_key_reaches_the_selector_entry() {
        // registered_profiles_strict used to have nowhere to put an icon_key at all, so this could
        // never have worked regardless of what SelectorEntry's own construction did with it — the
        // selector's card grid needs a real icon per profile, not the hardcoded None it was stuck
        // with before.
        let dir = temp_dir("selector-icon");
        std::fs::write(
            dir.join("profiles.json"),
            serde_json::json!({ "profiles": [{ "id": "alpha", "name": "Alpha", "db_path": dir.join("vaultspend.db").to_string_lossy(), "icon_key": "cat" }] }).to_string(),
        )
        .unwrap();
        let runtime = AppRuntime::no_profile_open();
        let status = LaunchStatus::new(dir.clone());

        let state = startup_state_for_registry(&dir.join("config.json"), &runtime, &status, None);

        match state {
            StartupState::Selector { profiles, .. } => assert_eq!(profiles[0].icon_key.as_deref(), Some("cat")),
            other => panic!("expected Selector, got {other:?}"),
        }
    }

    #[test]
    fn no_registry_at_all_skips_the_selector_exactly_like_before() {
        let dir = temp_dir("selector-none");
        let runtime = AppRuntime::no_profile_open();
        runtime.install(AppState::open(dir.join("vaultspend.db")).unwrap());
        let status = LaunchStatus::new(dir.clone());

        let state = startup_state_for_registry(&dir.join("config.json"), &runtime, &status, None);

        assert_eq!(state, StartupState::Open);
    }

    #[test]
    fn a_protected_profile_locked_by_the_runtime_reports_locked_with_its_name() {
        let dir = temp_dir("selector-locked");
        let alpha = dir.join("alpha").join("vaultspend.db");
        make_database(&alpha);
        write_registry(&dir, &[("alpha", "Alpha", alpha.clone())]);
        let runtime = AppRuntime::no_profile_open();
        runtime.lock_profile("alpha");
        let status = LaunchStatus::new(dir.clone());

        let state = startup_state_for_registry(&dir.join("config.json"), &runtime, &status, None);

        assert_eq!(
            state,
            StartupState::Locked {
                profile_id: "alpha".to_string(),
                profile_name: "Alpha".to_string(),
                notice: None,
            }
        );
    }

    #[test]
    fn the_lock_screen_and_profile_list_carry_the_runtime_gate_notice() {
        let dir = temp_dir("gate-notice");
        let alpha = dir.join("alpha").join("vaultspend.db");
        make_database(&alpha);
        write_registry(&dir, &[("alpha", "Alpha", alpha.clone())]);
        let runtime = AppRuntime::no_profile_open();
        runtime.lock_profile("alpha");
        runtime.set_gate_notice("Saved.".to_string());
        let status = LaunchStatus::new(dir.clone());

        let locked = startup_state_for_registry(&dir.join("config.json"), &runtime, &status, None);
        runtime.release_lock();
        let selector = startup_state_for_registry(&dir.join("config.json"), &runtime, &status, None);

        assert!(matches!(locked, StartupState::Locked { notice: Some(ref n), .. } if n == "Saved."));
        assert!(matches!(selector, StartupState::Selector { notice: Some(ref n), .. } if n == "Saved."));
        assert_eq!(serde_json::to_value(&locked).unwrap()["notice"], "Saved.");
    }

    #[test]
    fn no_gate_notice_leaves_the_field_out_of_the_page_state() {
        let state = StartupState::Locked {
            profile_id: "alpha".into(),
            profile_name: "Alpha".into(),
            notice: None,
        };
        assert!(serde_json::to_value(&state).unwrap().get("notice").is_none());
    }

    #[test]
    fn the_last_used_id_is_carried_into_the_selector_when_present() {
        let dir = temp_dir("selector-last-used");
        write_registry(
            &dir,
            &[
                ("default", "Default", dir.join("vaultspend.db")),
                ("second", "Second", dir.join("second.db")),
            ],
        );
        let runtime = AppRuntime::no_profile_open();
        let status = LaunchStatus::new(dir.clone());

        let state = startup_state_for_registry(&dir.join("config.json"), &runtime, &status, Some("second"));

        match state {
            StartupState::Selector { last_used_id, .. } => assert_eq!(last_used_id, Some("second".to_string())),
            other => panic!("expected Selector, got {other:?}"),
        }
    }

    #[test]
    fn a_registry_that_lost_its_last_used_entry_still_shows_the_selector() {
        let dir = temp_dir("selector-stale-last-used");
        write_registry(&dir, &[("default", "Default", dir.join("vaultspend.db"))]);
        let runtime = AppRuntime::no_profile_open();
        let status = LaunchStatus::new(dir.clone());

        let state = startup_state_for_registry(&dir.join("config.json"), &runtime, &status, Some("deleted-profile"));

        match state {
            StartupState::Selector { last_used_id, .. } => assert_eq!(last_used_id, None, "a stale id is not offered as if it still existed"),
            other => panic!("expected Selector, got {other:?}"),
        }
    }

    #[test]
    fn an_empty_registry_file_is_a_distinct_escape_never_a_silent_default_open() {
        // Not the same thing as no `profiles.json` at all (that case is
        // `no_registry_at_all_skips_the_selector_exactly_like_before`, above) — a *present but
        // empty* file is what v2's architecture note means by "never silently invent or open
        // Default."
        let dir = temp_dir("selector-empty-file");
        write_registry(&dir, &[]);
        let runtime = AppRuntime::no_profile_open();
        let status = LaunchStatus::new(dir.clone());

        let state = startup_state_for_registry(&dir.join("config.json"), &runtime, &status, None);

        assert_eq!(state, StartupState::EmptyRegistry);
        assert!(!dir.join("vaultspend.db").exists(), "nothing is opened on the person's behalf");
    }

    // ---- the escape actions ----

    #[test]
    fn a_new_data_file_gets_its_own_folder_and_the_old_file_is_left_alone() {
        let dir = temp_dir("fresh-file");
        let old = dir.join("vaultspend.db");
        std::fs::write(&old, b"this is not a database").unwrap();
        write_registry(&dir, &[("default", "Default", old.clone())]);
        let config_path = dir.join("config.json");

        let opened = start_new_data_file_at(&config_path, &dir, Some(&old), now()).ok().unwrap();

        assert_eq!(opened.db_path, dir.join("profiles").join("started-20260921-090000").join("vaultspend.db"));
        assert!(opened.db_path.exists());
        assert_eq!(std::fs::read(&old).unwrap(), b"this is not a database", "the old file is not touched");
        assert_eq!(config::read_location_strict(&config_path).unwrap(), Some(opened.db_path.clone()));
        assert_eq!(
            profiles::registered_profiles_strict(&config_path).unwrap()[0].db_path,
            opened.db_path,
            "the profile that used the old file follows"
        );
    }

    #[test]
    fn two_new_data_files_started_in_the_same_second_do_not_collide() {
        let dir = temp_dir("fresh-file-twice");
        let config_path = dir.join("config.json");

        let first = start_new_data_file_at(&config_path, &dir, None, now()).ok().unwrap();
        let second = start_new_data_file_at(&config_path, &dir, None, now()).ok().unwrap();

        assert_ne!(first.db_path, second.db_path);
        assert!(first.db_path.exists() && second.db_path.exists());
    }

    #[test]
    fn a_new_data_file_can_be_started_when_the_old_place_is_gone() {
        let dir = temp_dir("fresh-file-gone");
        let gone = dir.join("unplugged").join("vaultspend.db");
        let config_path = dir.join("config.json");
        config::write_db_location_config(&config_path, &gone).unwrap();

        let opened = start_new_data_file_at(&config_path, &dir, Some(&gone), now()).ok().unwrap();

        assert_eq!(config::read_location_strict(&config_path).unwrap(), Some(opened.db_path));
        assert!(!gone.parent().unwrap().exists(), "nothing is created at the old place");
    }

    #[test]
    fn starting_a_new_profile_list_sets_a_damaged_one_aside_and_never_a_good_one() {
        let dir = temp_dir("fresh-list");
        let config_path = dir.join("config.json");
        write_registry(&dir, &[("default", "Default", dir.join("vaultspend.db"))]);

        assert!(start_new_profile_list_at(&config_path).is_err(), "a readable list must not be set aside");
        assert!(dir.join("profiles.json").exists());

        std::fs::write(dir.join("profiles.json"), b"garbage").unwrap();
        start_new_profile_list_at(&config_path).unwrap();

        assert!(!dir.join("profiles.json").exists());
        assert_eq!(std::fs::read(dir.join("profiles.json.damaged")).unwrap(), b"garbage");
    }

    #[test]
    fn open_reviews_end_when_the_profile_locks_or_changes() {
        let holdings = crate::holding_import::Sessions::default();
        let source = budget_core::holding_import::parse_source("S,Q,P,C\nA,1,10,5\n", "csv").unwrap();
        holdings.0.lock().unwrap().insert(
            "preview".into(),
            crate::holding_import::Session {
                generation: 1,
                created: std::time::Instant::now(),
                source,
                account_id: None,
                rows: vec![],
            },
        );
        let statements = crate::statement_review::Sessions::default();
        statements
            .replace(crate::statement_review::tests::session("review", 1, std::time::Instant::now()))
            .unwrap();

        end_open_reviews(Some(&holdings), Some(&statements));

        assert!(holdings.0.lock().unwrap().is_empty());
        assert!(statements.0.lock().unwrap().is_none(), "the statement review and its text are dropped");
        end_open_reviews(None, None); // Nothing managed yet: nothing to do.
    }
}
