//! Profile selection, unlock and manual lock (plan v2 §4.4-4.5). Thin wrappers: all the real logic
//! (attempt delays, the crypto, choosing the next `StartupState`) lives in `protection::session`,
//! `budget_core::protection`/`store`, and `startup::startup_state_for_registry`.
use crate::commands::{AppState, AppStateHandle};
use crate::config::AppPaths;
use crate::device_settings::DeviceSettingsStore;
use crate::profiles;
use crate::protection::session::{Sessions, SetupChallenge, SetupKind};
use crate::startup::{self, LaunchStatus, StartupState};
use budget_core::protection::keyfile::KeyFile;
use budget_core::protection::recovery::RecoveryCode;
use budget_core::store::{DatabaseKey, Store};
use serde::Serialize;
use tauri::Manager;

fn current_db_path(paths: &AppPaths) -> std::path::PathBuf {
    paths.db_path.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

fn current_key_file(paths: &AppPaths, runtime: &AppStateHandle, expected_generation: u64) -> Result<(std::path::PathBuf, KeyFile), String> {
    let _open = runtime.lock()?;
    if paths.current_generation() != expected_generation {
        return Err("The active profile changed before the password could be checked.".into());
    }
    let db_path = current_db_path(paths);
    let key = KeyFile::read(&budget_core::protection::keyfile::key_file_path_for(&db_path)).map_err(|e| e.to_string())?;
    Ok((db_path, key))
}

const PASSWORD_SAVED_REOPEN_FAILED: &str =
    "Your new password is saved, but Vault Spend couldn't reopen the profile. Unlock it with your new password.";
const RECOVERY_KEY_SAVED_REOPEN_FAILED: &str =
    "Your new recovery key is saved, but Vault Spend couldn't reopen the profile. Unlock it with your password.";
const PROTECTION_ON_REOPEN_FAILED: &str = "Password protection is on, but Vault Spend couldn't reopen the profile. Unlock it with your new password.";
const PROTECTION_REMOVED_REOPEN_FAILED: &str =
    "Password protection is off, but Vault Spend couldn't reopen the profile. Open it again from this list.";

/// A protection change that has already gone through: the profile list points at the new file.
#[derive(Clone, Copy)]
enum Committed {
    Password,
    RecoveryKey,
    ProtectionOn,
    ProtectionOff,
}

impl Committed {
    fn notice(self) -> &'static str {
        match self {
            Committed::Password => PASSWORD_SAVED_REOPEN_FAILED,
            Committed::RecoveryKey => RECOVERY_KEY_SAVED_REOPEN_FAILED,
            Committed::ProtectionOn => PROTECTION_ON_REOPEN_FAILED,
            Committed::ProtectionOff => PROTECTION_REMOVED_REOPEN_FAILED,
        }
    }
}

/// Debug builds only: an E2E run with `VAULTSPEND_FAILPOINT=reopen_after_commit` makes opening the
/// new file fail, so the path below can be driven end to end.
fn reopen_failpoint<T>(reopened: Result<T, String>) -> Result<T, String> {
    #[cfg(debug_assertions)]
    if std::env::var_os("VAULTSPEND_DB_DIR").is_some() && std::env::var("VAULTSPEND_FAILPOINT").as_deref() == Ok("reopen_after_commit") {
        return Err("failpoint: reopen_after_commit".to_string());
    }
    reopened
}

/// When a committed change's new file can't be opened, the old file must not stay open: anything
/// written to it would be lost once the change finishes, and the usual lock would back it up with
/// the old key. So the session at `session_generation` (none when recovering from the lock screen)
/// closes without a backup, and the lock screen, or the profile list for an unprotected profile,
/// says what happened.
fn close_after_failed_reopen(
    paths: &AppPaths,
    runtime: &AppStateHandle,
    profile_id: &str,
    session_generation: Option<u64>,
    new_db_path: &std::path::Path,
    change: Committed,
) {
    if let Some(generation) = session_generation {
        let closed = runtime.lock_open_profile(
            profile_id,
            || paths.current_generation() == generation,
            |_| {
                paths.bump_generation();
                None
            },
        );
        if let Err(reason) = closed {
            eprintln!("couldn't close the profile after a failed reopen: {reason}");
        }
    }
    *paths.db_path.lock().unwrap_or_else(|e| e.into_inner()) = new_db_path.to_path_buf();
    if matches!(change, Committed::ProtectionOff) {
        runtime.release_lock();
    }
    runtime.set_gate_notice(change.notice().to_string());
}

fn after_failed_reopen(
    app: &tauri::AppHandle,
    profile_id: &str,
    session_generation: Option<u64>,
    new_db_path: &std::path::Path,
    change: Committed,
    reason: &str,
) {
    use tauri::Manager;
    eprintln!("the change is saved but its new file couldn't be opened: {reason}");
    close_after_failed_reopen(
        &app.state::<AppPaths>(),
        &app.state::<AppStateHandle>(),
        profile_id,
        session_generation,
        new_db_path,
        change,
    );
    if let Some(generation) = session_generation {
        app.state::<crate::auto_lock::AutoLockController>().disarm(profile_id, generation);
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct AutoLockSettingsDto {
    pub inactivity_minutes: u32,
    pub lock_when_hidden: bool,
    pub lock_on_focus_loss: bool,
    pub lock_on_system_event: bool,
    pub system_event_supported: bool,
}

impl From<profiles::AutoLockSettings> for AutoLockSettingsDto {
    fn from(settings: profiles::AutoLockSettings) -> Self {
        Self {
            inactivity_minutes: settings.inactivity_minutes,
            lock_when_hidden: settings.lock_when_hidden,
            lock_on_focus_loss: settings.lock_on_focus_loss,
            lock_on_system_event: settings.lock_on_system_event,
            system_event_supported: cfg!(windows),
        }
    }
}

#[tauri::command]
pub fn get_auto_lock_settings(paths: tauri::State<AppPaths>, runtime: tauri::State<AppStateHandle>) -> Result<AutoLockSettingsDto, String> {
    let _open = runtime.lock()?;
    let db_path = current_db_path(&paths);
    let profile_id = profiles::profile_id_for(&paths.config_path, &db_path);
    profiles::auto_lock_settings_for(&paths.config_path, &db_path, &profile_id).map(Into::into)
}

#[tauri::command]
pub fn set_auto_lock_settings(
    settings: profiles::AutoLockSettings,
    expected_generation: u64,
    app: tauri::AppHandle,
    paths: tauri::State<AppPaths>,
    runtime: tauri::State<AppStateHandle>,
) -> Result<(), String> {
    if paths.current_generation() != expected_generation {
        return Err("The active profile changed before automatic-lock settings could be saved.".to_string());
    }
    {
        let _open = runtime.lock()?;
        let db_path = current_db_path(&paths);
        let profile_id = profiles::profile_id_for(&paths.config_path, &db_path);
        profiles::set_auto_lock_settings(&paths.config_path, &db_path, &profile_id, settings)?;
    }
    crate::auto_lock::arm_current_profile(&app);
    Ok(())
}

#[tauri::command]
pub fn show_profile_selector(
    paths: tauri::State<AppPaths>,
    runtime: tauri::State<AppStateHandle>,
    status: tauri::State<LaunchStatus>,
    device: tauri::State<DeviceSettingsStore>,
) -> StartupState {
    // The only caller is the lock screen's "Switch profile" button, which always means "abandon
    // this locked profile and let me pick another" — release the lock FIRST, or startup_state_for_
    // registry's own Locked-first check (the same one every passive state query relies on) would
    // just hand back the exact same Locked state, making this button a permanent no-op. Never
    // discards a real OPEN session: release_lock is a no-op on anything but a genuinely locked slot.
    runtime.release_lock();
    startup::startup_state_for_registry(&paths.config_path, &runtime, &status, device.snapshot().last_used_profile_id.as_deref())
}

/// Without an active session, opens an unprotected profile straight away or moves a protected one
/// to `Locked`. Refuses an id that no longer exists.
#[tauri::command]
pub fn select_profile(
    id: String,
    app: tauri::AppHandle,
    paths: tauri::State<AppPaths>,
    runtime: tauri::State<AppStateHandle>,
    status: tauri::State<LaunchStatus>,
    device: tauri::State<DeviceSettingsStore>,
) -> Result<StartupState, String> {
    let _timer = crate::open_timing::begin("select_profile");
    let target = profiles::registered_profiles_strict(&paths.config_path)
        .map_err(|p| p.reason)?
        .into_iter()
        .find(|p| p.id == id)
        .ok_or_else(|| "That profile no longer exists.".to_string())?;
    crate::open_timing::mark("read_profiles");

    if target.protection.is_some() {
        runtime.lock_profile(&id);
        let next = startup::startup_state_for_registry(&paths.config_path, &runtime, &status, Some(&id));
        startup::broadcast_state(&app);
        return Ok(next);
    }
    match startup::open_registered_profile(&paths.config_path, &id) {
        Ok((_, opened)) => {
            let _ = device.update(|s| s.note_last_used(&id));
            crate::open_timing::mark("save_last_used");
            startup::activate(&app, opened);
            startup::broadcast_state(&app);
            crate::open_timing::mark("broadcast");
            Ok(StartupState::Open)
        }
        Err(e) => Err(e),
    }
}

#[tauri::command]
pub fn unlock_profile(
    id: String,
    password: String,
    app: tauri::AppHandle,
    paths: tauri::State<AppPaths>,
    device: tauri::State<DeviceSettingsStore>,
    sessions: tauri::State<Sessions>,
) -> Result<StartupState, String> {
    let _timer = crate::open_timing::begin("unlock_profile");
    let expected_generation = paths.current_generation();
    let target = profiles::registered_profiles_strict(&paths.config_path)
        .map_err(|p| p.reason)?
        .into_iter()
        .find(|p| p.id == id)
        .ok_or_else(|| "That profile no longer exists.".to_string())?;
    let protection = target.protection.ok_or_else(|| "That profile is not password protected.".to_string())?;
    if protection.format != budget_core::protection::keyfile::FORMAT {
        return Err("This profile was protected by a newer version of Vault Spend. Update Vault Spend to open it.".to_string());
    }
    let key_file_path = budget_core::protection::keyfile::key_file_path_for(&target.db_path);
    let key_file = KeyFile::read(&key_file_path).map_err(|e| e.to_string())?;
    crate::open_timing::mark("read_key_file");
    let dek = sessions.check_password(&key_file, &password)?;
    crate::open_timing::mark("check_password");
    let state = AppState::open_with_key(&target.db_path, DatabaseKey::Raw(dek.as_bytes())).map_err(|e| e.to_string())?;
    crate::open_timing::mark("open_database");
    if paths.current_generation() != expected_generation {
        return Err("The active profile changed before this profile could be unlocked.".into());
    }
    let _ = device.update(|s| s.note_last_used(&id));
    startup::activate(
        &app,
        startup::OpenedProfile {
            state,
            db_path: target.db_path,
        },
    );
    sessions.note_unlock(paths.current_generation(), crate::protection::password_rules::below_minimum(&password));
    startup::broadcast_state(&app);
    Ok(StartupState::Open)
}

/// Whether the profile open at `expected_generation` was unlocked with a password shorter than the
/// current minimum. Never persisted; a changed generation always answers false.
#[tauri::command]
pub fn password_nudge(expected_generation: u64, sessions: tauri::State<Sessions>) -> bool {
    sessions.nudge_for(expected_generation)
}

/// Drops the open profile, requiring `expected_generation` to still match (a stale caller — e.g. a
/// second lock button click that lost a race — must not lock a *different* profile that opened in
/// the meantime).
/// A password action writes the same data to a new file. Phone copies stay admitted, so changes a phone
/// has not sent yet still apply. A failure only ends them.
fn keep_phone_copies(app: &tauri::AppHandle, profile_id: &str, old: &std::path::Path, new: &std::path::Path) {
    use tauri::Manager;
    if let Err(error) = app.state::<crate::mobile::api::MobileAccess>().admission.moved(profile_id, old, new) {
        eprintln!("{error}");
    }
}

#[tauri::command]
pub fn lock_current_profile(expected_generation: u64, app: tauri::AppHandle, paths: tauri::State<AppPaths>) -> Result<StartupState, String> {
    let profile_id = profiles::profile_id_for(&paths.config_path, &current_db_path(&paths));
    crate::auto_lock::lock_profile(&app, &profile_id, expected_generation, crate::auto_lock::LockReason::Manual)
}

#[tauri::command]
pub fn log_out(expected_generation: u64, app: tauri::AppHandle, paths: tauri::State<AppPaths>) -> Result<StartupState, String> {
    let profile_id = profiles::profile_id_for(&paths.config_path, &current_db_path(&paths));
    crate::auto_lock::log_out(&app, &profile_id, expected_generation)
}

/// Turns password protection on for the currently open (and so far unprotected) profile — the
/// journaled conversion itself lives in `protection::transition::enable_protection`; this function
/// just supplies the profile identity from the live session, then hot-swaps the connection to the
/// freshly encrypted file the same way `unlock_profile` swaps in a freshly opened one (`startup::
/// activate`, not a raw field assignment, so the second backup folder, the tray and the due-backup
/// check all run exactly as they do on every other profile-open). Returns the one-time recovery
/// code (never stored) for the caller to show, once, before it is gone forever.
///
/// Deliberately **not** a `#[tauri::command]` (Phase C, Task 7) — Task 6's `commit_protection_setup`
/// is the only correct way to reach this, since it enforces the 2-of-7 recovery-code confirmation
/// first. Registering this as its own directly invokable command would let the frontend (or a bug)
/// call straight through to it, encrypting a profile with nobody ever having proven they wrote the
/// recovery code down. It stays a plain function, called only from `commit_protection_setup` below.
pub fn enable_profile_protection_with_recovery(
    password: String,
    recovery_code: budget_core::protection::recovery::RecoveryCode,
    app: tauri::AppHandle,
    paths: tauri::State<AppPaths>,
    runtime: tauri::State<AppStateHandle>,
) -> Result<String, String> {
    crate::backups::wait_for_background_copies_or_stop()?;
    crate::protection::password_rules::check_new_password(&password)?;
    enable_profile_protection_unchecked(password, recovery_code, app, paths, runtime)
}

/// The conversion itself, without the password rule. Only `enable_profile_protection_with_recovery` (which
/// applies the rule) and the debug-only short-password fixture call it.
pub(crate) fn enable_profile_protection_unchecked(
    password: String,
    recovery_code: budget_core::protection::recovery::RecoveryCode,
    app: tauri::AppHandle,
    paths: tauri::State<AppPaths>,
    runtime: tauri::State<AppStateHandle>,
) -> Result<String, String> {
    let db_path = current_db_path(&paths);
    let profile_id = profiles::profile_id_for(&paths.config_path, &db_path);
    let (key_file, recovery_code, target_path) = {
        // Held for the whole conversion, not just released after reading the source: nothing else
        // may mutate this profile's data while it is being exported into and verified against the
        // new encrypted file.
        let session = runtime.lock()?;
        let converted = crate::protection::transition::enable_protection_with_recovery(
            &paths.config_path,
            &profile_id,
            &db_path,
            &session.store,
            &password,
            recovery_code,
            chrono::Local::now().naive_local(),
        )?;
        // What the replaced files are now, so cleanup deletes them only while they stay that way.
        // The conversion is already committed, so a failure to save must not stop the reopen.
        if let Err(error) = app
            .state::<DeviceSettingsStore>()
            .update(|settings| settings.record_left_behind(&profile_id, &db_path))
        {
            eprintln!("couldn't record the files left by password protection: {error}");
        }
        converted
    };
    keep_phone_copies(&app, &profile_id, &db_path, &target_path);
    let session_generation = paths.current_generation();
    let reopened = key_file
        .unlock_with_password(&password)
        .map_err(|e| e.to_string())
        .and_then(|dek| AppState::open_with_key(&target_path, DatabaseKey::Raw(dek.as_bytes())).map_err(|e| e.to_string()));
    match reopen_failpoint(reopened) {
        Ok(state) => startup::activate(&app, startup::OpenedProfile { state, db_path: target_path }),
        Err(reason) => after_failed_reopen(
            &app,
            &profile_id,
            Some(session_generation),
            &target_path,
            Committed::ProtectionOn,
            &reason,
        ),
    }
    startup::broadcast_state(&app);
    Ok(recovery_code.display())
}

#[tauri::command]
pub fn verify_current_password(
    password: String,
    expected_generation: u64,
    paths: tauri::State<AppPaths>,
    runtime: tauri::State<AppStateHandle>,
    sessions: tauri::State<Sessions>,
) -> Result<(), String> {
    if paths.current_generation() != expected_generation {
        return Err("The active profile changed before the password could be checked.".to_string());
    }
    let (_db_path, key_file) = current_key_file(&paths, &runtime, expected_generation)?;
    sessions.check_password(&key_file, &password)?;
    let _open = runtime.lock()?;
    if paths.current_generation() != expected_generation {
        return Err("The active profile changed before the password could be checked.".into());
    }
    Ok(())
}

#[tauri::command]
pub fn change_password(
    current_password: String,
    token: String,
    answers: [String; 2],
    app: tauri::AppHandle,
    paths: tauri::State<AppPaths>,
    runtime: tauri::State<AppStateHandle>,
    sessions: tauri::State<Sessions>,
) -> Result<String, String> {
    crate::backups::wait_for_background_copies_or_stop()?;
    let (new_password, recovery_code, expected_generation) = sessions.take_verified_setup(&token, &answers, SetupKind::Password)?;
    if paths.current_generation() != expected_generation {
        return Err("The active profile changed before the password could be changed.".to_string());
    }
    let (db_path, key_file) = current_key_file(&paths, &runtime, expected_generation)?;
    let profile_id = profiles::profile_id_for(&paths.config_path, &db_path);
    sessions.check_password(&key_file, &current_password)?;
    let (key_file, committed_recovery_code, target_path) = {
        let session = runtime.lock()?;
        if paths.current_generation() != expected_generation {
            return Err("The active profile changed before this operation could finish.".into());
        }
        crate::protection::lifecycle::rotate_password_with_recovery(
            &paths.config_path,
            &profile_id,
            &db_path,
            &session.store,
            &current_password,
            &new_password,
            recovery_code,
            chrono::Local::now().naive_local(),
        )?
    };
    keep_phone_copies(&app, &profile_id, &db_path, &target_path);
    let reopened = key_file
        .unlock_with_password(&new_password)
        .map_err(|e| e.to_string())
        .and_then(|dek| AppState::open_with_key(&target_path, DatabaseKey::Raw(dek.as_bytes())).map_err(|e| e.to_string()));
    match reopen_failpoint(reopened) {
        Ok(state) => startup::activate(&app, startup::OpenedProfile { state, db_path: target_path }),
        Err(reason) => after_failed_reopen(&app, &profile_id, Some(expected_generation), &target_path, Committed::Password, &reason),
    }
    if let Err(reason) = crate::protection::lifecycle::complete_committed_rotation(&paths.config_path) {
        eprintln!("password rotation committed; old-file cleanup will resume on restart: {reason}");
    }
    startup::broadcast_state(&app);
    Ok(committed_recovery_code.display())
}

#[tauri::command]
pub fn begin_regenerate_recovery(
    current_password: String,
    expected_generation: u64,
    paths: tauri::State<AppPaths>,
    runtime: tauri::State<AppStateHandle>,
    sessions: tauri::State<Sessions>,
) -> Result<SetupChallenge, String> {
    if paths.current_generation() != expected_generation {
        return Err("The active profile changed before the password could be checked.".to_string());
    }
    let (_db_path, key_file) = current_key_file(&paths, &runtime, expected_generation)?;
    sessions.check_password(&key_file, &current_password)?;
    let _open = runtime.lock()?;
    if paths.current_generation() != expected_generation {
        return Err("The active profile changed before the password could be checked.".into());
    }
    Ok(sessions.begin_setup(&current_password, expected_generation, SetupKind::Regenerate))
}

#[tauri::command]
pub fn commit_regenerate_recovery(
    token: String,
    answers: [String; 2],
    app: tauri::AppHandle,
    paths: tauri::State<AppPaths>,
    runtime: tauri::State<AppStateHandle>,
    sessions: tauri::State<Sessions>,
) -> Result<String, String> {
    let (current_password, recovery_code, expected_generation) = sessions.take_verified_setup(&token, &answers, SetupKind::Regenerate)?;
    if paths.current_generation() != expected_generation {
        return Err("The active profile changed before the recovery key could be regenerated.".to_string());
    }
    let (db_path, _) = current_key_file(&paths, &runtime, expected_generation)?;
    let profile_id = profiles::profile_id_for(&paths.config_path, &db_path);
    let (key_file, committed_recovery_code, target_path) = {
        let session = runtime.lock()?;
        if paths.current_generation() != expected_generation {
            return Err("The active profile changed before the recovery key could be regenerated.".to_string());
        }
        crate::protection::lifecycle::regenerate_recovery_with_rotation(
            &paths.config_path,
            &profile_id,
            &db_path,
            &session.store,
            &current_password,
            recovery_code,
            chrono::Local::now().naive_local(),
        )?
    };
    keep_phone_copies(&app, &profile_id, &db_path, &target_path);
    let reopened = key_file
        .unlock_with_password(&current_password)
        .map_err(|e| e.to_string())
        .and_then(|dek| AppState::open_with_key(&target_path, DatabaseKey::Raw(dek.as_bytes())).map_err(|e| e.to_string()));
    match reopen_failpoint(reopened) {
        Ok(state) => {
            startup::activate(&app, startup::OpenedProfile { state, db_path: target_path });
            // `activate` bumps the generation, so carry the weak-password nudge over to the new one.
            sessions.note_unlock(
                paths.current_generation(),
                crate::protection::password_rules::below_minimum(&current_password),
            );
        }
        Err(reason) => after_failed_reopen(
            &app,
            &profile_id,
            Some(expected_generation),
            &target_path,
            Committed::RecoveryKey,
            &reason,
        ),
    }
    if let Err(reason) = crate::protection::lifecycle::complete_committed_rotation(&paths.config_path) {
        eprintln!("recovery key rotation committed; old-file cleanup will resume on restart: {reason}");
    }
    startup::broadcast_state(&app);
    Ok(committed_recovery_code.display())
}

#[tauri::command]
pub fn remove_protection(
    current_password: String,
    expected_generation: u64,
    app: tauri::AppHandle,
    paths: tauri::State<AppPaths>,
    runtime: tauri::State<AppStateHandle>,
    sessions: tauri::State<Sessions>,
) -> Result<(), String> {
    crate::backups::wait_for_background_copies_or_stop()?;
    if paths.current_generation() != expected_generation {
        return Err("The active profile changed before protection could be removed.".to_string());
    }
    let (db_path, key_file) = current_key_file(&paths, &runtime, expected_generation)?;
    let profile_id = profiles::profile_id_for(&paths.config_path, &db_path);
    sessions.check_password(&key_file, &current_password)?;
    // Turning protection off forgets the file it replaced, so its location is remembered here. It is
    // not marked again: whatever is there now can't be certified as what was left.
    if let Some(former) = profiles::former_plaintext_path_for(&paths.config_path, &db_path, &profile_id)? {
        app.state::<DeviceSettingsStore>().update(|settings| {
            settings
                .left_behind
                .entry(profile_id.clone())
                .or_default()
                .data_files
                .insert(former.to_string_lossy().into_owned());
        })?;
    }
    let target_path = {
        let session = runtime.lock()?;
        if paths.current_generation() != expected_generation {
            return Err("The active profile changed before this operation could finish.".into());
        }
        crate::protection::lifecycle::remove_protection(
            &paths.config_path,
            &profile_id,
            &db_path,
            &session.store,
            &current_password,
            chrono::Local::now().naive_local(),
        )?
    };
    keep_phone_copies(&app, &profile_id, &db_path, &target_path);
    match reopen_failpoint(AppState::open(&target_path).map_err(|e| e.to_string())) {
        Ok(state) => startup::activate(&app, startup::OpenedProfile { state, db_path: target_path }),
        Err(reason) => after_failed_reopen(
            &app,
            &profile_id,
            Some(expected_generation),
            &target_path,
            Committed::ProtectionOff,
            &reason,
        ),
    }
    if let Err(reason) = crate::protection::lifecycle::complete_committed_removal(&paths.config_path) {
        eprintln!("protection removal committed; encrypted-file cleanup will resume on restart: {reason}");
    }
    startup::broadcast_state(&app);
    Ok(())
}

/// A fast, non-committing check used only to fail early in the recover-via-code dialog's first step,
/// before the person is asked to choose a new password. `commit_recovery` re-verifies for real
/// (against the on-disk key file, inside `rotate_dek`) regardless of what this returns. Subject to
/// the same per-profile attempt delays as a password attempt — the two share one `Sessions` table
/// keyed on the profile key file protection identity, so a person can't bypass the delay by switching between password and
/// recovery-code guesses.
#[tauri::command]
pub fn verify_recovery_code(id: String, code: String, paths: tauri::State<AppPaths>, sessions: tauri::State<Sessions>) -> Result<(), String> {
    let target = profiles::registered_profiles_strict(&paths.config_path)
        .map_err(|p| p.reason)?
        .into_iter()
        .find(|p| p.id == id)
        .ok_or_else(|| "That profile no longer exists.".to_string())?;
    let key_file = KeyFile::read(&budget_core::protection::keyfile::key_file_path_for(&target.db_path)).map_err(|e| e.to_string())?;
    sessions.check_recovery(&key_file, &code)?;
    Ok(())
}

/// Re-verifies the recovery code (fail fast, same check as `verify_recovery_code`, committing
/// nothing) then starts the shared 2-of-7 challenge for the new password the person is about to set.
/// `expected_generation` guards against something else changing state mid-dialog, the same
/// convention every other multi-step protection command already follows — even though nothing is
/// open yet here, `AppPaths::generation` is a plain counter, not scoped to an open session.
#[tauri::command]
pub fn begin_recovery(
    id: String,
    code: String,
    new_password: String,
    expected_generation: u64,
    paths: tauri::State<AppPaths>,
    sessions: tauri::State<Sessions>,
) -> Result<SetupChallenge, String> {
    crate::protection::password_rules::check_new_password(&new_password)?;
    if paths.current_generation() != expected_generation {
        return Err("Something else changed before recovery could continue.".to_string());
    }
    let target = profiles::registered_profiles_strict(&paths.config_path)
        .map_err(|p| p.reason)?
        .into_iter()
        .find(|p| p.id == id)
        .ok_or_else(|| "That profile no longer exists.".to_string())?;
    let key_file = KeyFile::read(&budget_core::protection::keyfile::key_file_path_for(&target.db_path)).map_err(|e| e.to_string())?;
    sessions.check_recovery(&key_file, &code)?;
    if paths.current_generation() != expected_generation {
        return Err("Something else changed before recovery could continue.".into());
    }
    Ok(sessions.begin_setup(&new_password, expected_generation, SetupKind::Recovery))
}

/// Finishes recovery for `id`: re-verifies `code` against the on-disk key file one more time (never
/// trusting `begin_recovery`'s earlier check alone), opens the profile with the DEK it unwraps, and
/// rotates to the confirmed new password via `protection::lifecycle::recover_password_with_recovery`
/// — the same journaled rotation `change_password` uses, so a kill mid-recovery resolves through the
/// exact startup recovery Task 2 already built (`recover_interrupted_rotation`). Activates the
/// profile on success, the same hot-swap `unlock_profile`/`change_password` already do.
#[tauri::command]
pub fn commit_recovery(
    id: String,
    code: String,
    token: String,
    answers: [String; 2],
    app: tauri::AppHandle,
    paths: tauri::State<AppPaths>,
    sessions: tauri::State<Sessions>,
) -> Result<String, String> {
    crate::backups::wait_for_background_copies_or_stop()?;
    let (new_password, new_recovery_code, expected_generation) = sessions.take_verified_setup(&token, &answers, SetupKind::Recovery)?;
    if paths.current_generation() != expected_generation {
        return Err("Something else changed before recovery could finish.".to_string());
    }
    let target = profiles::registered_profiles_strict(&paths.config_path)
        .map_err(|p| p.reason)?
        .into_iter()
        .find(|p| p.id == id)
        .ok_or_else(|| "That profile no longer exists.".to_string())?;
    let key_file = KeyFile::read(&budget_core::protection::keyfile::key_file_path_for(&target.db_path)).map_err(|e| e.to_string())?;
    let dek = sessions.check_recovery(&key_file, &code)?;
    let parsed = RecoveryCode::parse(&code).map_err(|_| "That recovery key didn't work.".to_string())?;
    if paths.current_generation() != expected_generation {
        return Err("Something else changed before recovery could finish.".into());
    }
    let opened = Store::open_with_key(&target.db_path, DatabaseKey::Raw(dek.as_bytes())).map_err(|e| e.to_string())?;
    let (new_key_file, committed_recovery_code, target_path) = crate::protection::lifecycle::recover_password_with_recovery(
        &paths.config_path,
        &id,
        &target.db_path,
        &opened,
        &parsed,
        &new_password,
        new_recovery_code,
        chrono::Local::now().naive_local(),
    )?;
    // On Windows, SQLite opens a file without delete-sharing, so `complete_committed_rotation`
    // below would fail to remove the old database while this connection to it is still alive — the
    // old file (and the recovery key that was just invalidated) would then survive on disk until
    // the next launch. Drop it now, the same way `change_password`'s own test already knows to.
    drop(opened);
    keep_phone_copies(&app, &id, &target.db_path, &target_path);
    let reopened = new_key_file
        .unlock_with_password(&new_password)
        .map_err(|e| e.to_string())
        .and_then(|dek| AppState::open_with_key(&target_path, DatabaseKey::Raw(dek.as_bytes())).map_err(|e| e.to_string()));
    match reopen_failpoint(reopened) {
        Ok(state) => startup::activate(&app, startup::OpenedProfile { state, db_path: target_path }),
        Err(reason) => after_failed_reopen(&app, &id, None, &target_path, Committed::Password, &reason),
    }
    if let Err(reason) = crate::protection::lifecycle::complete_committed_rotation(&paths.config_path) {
        eprintln!("recovery committed; old-file cleanup will resume on restart: {reason}");
    }
    startup::broadcast_state(&app);
    Ok(committed_recovery_code.display())
}

/// Starts the shared 2-of-7 recovery-key setup challenge (Phase C, Task 6), used by both turning
/// protection on for the current profile and creating a brand-new protected one. Which of those two
/// this is for is not asked here — only `password` and the generation the caller's session must
/// still match — and is instead supplied again to `commit_protection_setup`, since nothing about
/// which target this challenge is *for* needs remembering server-side in between: only the secret
/// (the password) and proof the recovery code was actually written down do.
#[tauri::command]
pub fn begin_protection_setup(password: String, expected_generation: u64, sessions: tauri::State<Sessions>) -> Result<SetupChallenge, String> {
    crate::protection::password_rules::check_new_password(&password)?;
    Ok(sessions.begin_setup(&password, expected_generation, SetupKind::Password))
}

#[tauri::command]
pub fn cancel_protection_setup(token: String, sessions: tauri::State<Sessions>) {
    sessions.cancel_setup(&token);
}

/// Finishes a setup once its challenge has been answered correctly: either protects the currently
/// open profile or creates a brand-new protected one. The existing-profile case delegates to
/// `enable_profile_protection` rather than re-deriving its own hot-swap — that command's own doc
/// comment explains why going through `startup::activate` (not a raw field assignment) matters, and
/// duplicating that logic here would only give it a second, easier-to-drift copy. A brand-new
/// profile is registered but never auto-opened here — Task 8's UI decides whether and how to switch
/// to it, the same way plaintext `create_profile` already leaves that choice to its own caller.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn commit_protection_setup(
    token: String,
    answers: [String; 2],
    target_profile_id: Option<String>,
    new_profile_name: Option<String>,
    app: tauri::AppHandle,
    paths: tauri::State<AppPaths>,
    runtime: tauri::State<AppStateHandle>,
    status: tauri::State<LaunchStatus>,
    sessions: tauri::State<Sessions>,
) -> Result<StartupState, String> {
    crate::backups::wait_for_background_copies_or_stop()?;
    let (password, recovery_code, expected_generation) = sessions.take_verified_setup(&token, &answers, SetupKind::Password)?;
    if paths.current_generation() != expected_generation {
        return Err("The active profile changed before setup could finish.".to_string());
    }
    match (target_profile_id, new_profile_name) {
        (Some(id), None) => {
            let active_id = profiles::profile_id_for(&paths.config_path, &current_db_path(&paths));
            if id != active_id {
                return Err("The active profile changed before setup could finish.".to_string());
            }
            enable_profile_protection_with_recovery(password, recovery_code, app, paths.clone(), runtime.clone())?;
            // Open, or the lock screen when the protected file couldn't be reopened.
            Ok(startup::startup_state_for_registry(&paths.config_path, &runtime, &status, None))
        }
        (None, Some(name)) => {
            let live_db_path = current_db_path(&paths);
            crate::protection::transition::create_protected_profile_with_recovery(
                &paths.config_path,
                &live_db_path,
                &name,
                &password,
                recovery_code,
                chrono::Local::now().naive_local(),
            )?;
            Ok(startup::startup_state_for_registry(&paths.config_path, &runtime, &status, None))
        }
        _ => Err("Specify exactly one of an existing profile to protect or a new profile name.".to_string()),
    }
}

/// Leftovers can only exist for a profile that was actually *converted* (the plaintext file
/// `enable_profile_protection` replaced) — a profile protected from creation never had one, and
/// `db_path` itself is by now the new encrypted file, not the plaintext original, so it must never
/// be passed to `list_leftovers` as the path to look for leftovers next to (see `profiles::
/// ProfileEntry::former_plaintext_path`'s doc comment).
#[tauri::command]
pub fn list_protection_leftovers(
    expected_profile_id: String,
    expected_generation: u64,
    paths: tauri::State<AppPaths>,
    device: tauri::State<DeviceSettingsStore>,
    runtime: tauri::State<AppStateHandle>,
) -> Result<Vec<crate::protection::leftovers::LeftoverEntry>, String> {
    let _open = runtime.lock()?;
    ensure_cleanup_origin(&paths, &expected_profile_id, expected_generation)?;
    let db_path = current_db_path(&paths);
    let profile_id = profiles::profile_id_for(&paths.config_path, &db_path);
    let Some(origins) = crate::protection::leftovers::origins_for(&paths.config_path, &db_path, &profile_id, &device.snapshot())? else {
        return Ok(Vec::new());
    };
    crate::protection::leftovers::list_for(&origins)
}

#[tauri::command]
pub fn delete_protection_leftovers(
    paths_to_delete: Vec<String>,
    expected_profile_id: String,
    expected_generation: u64,
    paths: tauri::State<AppPaths>,
    device: tauri::State<DeviceSettingsStore>,
    runtime: tauri::State<AppStateHandle>,
) -> Result<Vec<String>, String> {
    crate::backups::wait_for_background_copies_or_stop()?;
    let _open = runtime.lock()?;
    ensure_cleanup_origin(&paths, &expected_profile_id, expected_generation)?;
    let db_path = current_db_path(&paths);
    let profile_id = profiles::profile_id_for(&paths.config_path, &db_path);
    let Some(origins) = crate::protection::leftovers::origins_for(&paths.config_path, &db_path, &profile_id, &device.snapshot())? else {
        return Ok(paths_to_delete);
    };
    crate::protection::leftovers::delete_for(&paths_to_delete, &origins, &db_path)
}

/// Called only while holding the runtime slot: transitions cannot change the
/// profile/path between identity validation, inventory and bounded deletion.
fn ensure_cleanup_origin(paths: &AppPaths, expected_profile_id: &str, expected_generation: u64) -> Result<(), String> {
    let db_path = current_db_path(paths);
    if paths.current_generation() != expected_generation || profiles::profile_id_for(&paths.config_path, &db_path) != expected_profile_id {
        return Err("The active profile changed before plaintext cleanup could run. Check cleanup status again.".into());
    }
    Ok(())
}

#[cfg(test)]
mod phone_copy_tests {
    /// Each of these writes the same data to a new file, which the phone-access list has to be told
    /// about, or the computer refuses the changes a phone has not sent yet.
    #[test]
    fn every_action_that_rewrites_the_data_keeps_phone_copies_accepted() {
        let source = include_str!("protection_commands.rs").replace("\r\n", "\n");
        let source = source.split("#[cfg(test)]").next().unwrap();
        let rewrites = [
            "transition::enable_protection_with_recovery(",
            "lifecycle::rotate_password_with_recovery(",
            "lifecycle::regenerate_recovery_with_rotation(",
            "lifecycle::remove_protection(",
            "lifecycle::recover_password_with_recovery(",
        ];
        for rewrite in rewrites {
            let at = source.find(rewrite).unwrap_or_else(|| panic!("{rewrite} is no longer used here"));
            // The rest of the function it is called from.
            let rest = &source[at..];
            let body = &rest[..rest.find("\n}\n").unwrap()];
            assert!(body.contains("keep_phone_copies("), "{rewrite} drops the phone's unsent changes");
        }
    }
}

#[cfg(test)]
mod tests {
    // Command functions that take `tauri::State`/`tauri::AppHandle` cannot be called directly in a
    // unit test without a running Tauri app (there is no existing precedent for mocking that in
    // this codebase — `commands.rs`'s own tests exercise the plain functions underneath, e.g.
    // `profiles::create_profile`, not `commands::create_profile` itself). This module's behaviour
    // is therefore proved by: (a) the plain-function tests in `startup.rs`/`protection::session.rs`
    // that back every branch here, and (b) feature101/feature102 (Task 9), which drive the actual
    // compiled app through these exact commands over IPC.
    use super::*;
    use crate::runtime::RuntimeStatus;
    use std::path::{Path, PathBuf};
    use std::sync::atomic::AtomicU64;
    use std::sync::Mutex;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("vaultspend-reopen-test-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn now() -> chrono::NaiveDateTime {
        chrono::NaiveDate::from_ymd_opt(2026, 11, 19).unwrap().and_hms_opt(9, 0, 0).unwrap()
    }

    fn file_count(dir: &Path) -> usize {
        std::fs::read_dir(dir).map(|entries| entries.count()).unwrap_or(0)
    }

    /// A protected profile open in the runtime, as it is just before a password change commits.
    fn open_protected(dir: &Path, password: &str) -> (String, PathBuf, AppPaths, AppStateHandle) {
        let config_path = dir.join("config.json");
        let (id, key_file, _code, db_path) =
            crate::protection::transition::create_protected_profile(&config_path, &dir.join("v.db"), "Sam", password, now()).unwrap();
        let dek = key_file.unlock_with_password(password).unwrap();
        let runtime = AppStateHandle::no_profile_open();
        runtime.install(AppState::open_with_key(&db_path, DatabaseKey::Raw(dek.as_bytes())).unwrap());
        let paths = AppPaths {
            config_path,
            db_path: Mutex::new(db_path.clone()),
            generation: AtomicU64::new(7),
        };
        (id, db_path, paths, runtime)
    }

    #[test]
    fn a_failed_reopen_after_a_committed_password_change_locks_without_a_backup_and_lets_cleanup_finish() {
        let dir = temp_dir("password");
        let (id, old_db, paths, runtime) = open_protected(&dir, "old password 123");
        let (_key_file, _code, new_db) = {
            let session = runtime.lock().unwrap();
            crate::protection::lifecycle::rotate_password(
                &paths.config_path,
                &id,
                &old_db,
                &session.store,
                "old password 123",
                "brand new password!!",
                now(),
            )
            .unwrap()
        };
        let backups_dir = crate::backups::backups_dir_for(&new_db, true);
        let backups_before = file_count(&backups_dir);

        close_after_failed_reopen(&paths, &runtime, &id, Some(7), &new_db, Committed::Password);

        assert!(matches!(runtime.status(), RuntimeStatus::Locked { profile_id } if profile_id == id));
        assert_eq!(paths.current_generation(), 8, "requests from the old session must be refused");
        assert_eq!(*paths.db_path.lock().unwrap(), new_db);
        assert_eq!(runtime.gate_notice().as_deref(), Some(PASSWORD_SAVED_REOPEN_FAILED));
        assert_eq!(
            file_count(&backups_dir),
            backups_before,
            "no backup may be written with the old database key"
        );
        crate::protection::lifecycle::complete_committed_rotation(&paths.config_path).unwrap();
        assert!(!old_db.exists(), "the old file closes, so the old password stops opening anything");
        assert!(!budget_core::protection::keyfile::key_file_path_for(&old_db).exists());
    }

    #[test]
    fn a_failed_reopen_after_removing_protection_returns_to_the_profile_list() {
        let dir = temp_dir("removal");
        let (id, old_db, paths, runtime) = open_protected(&dir, "old password 123");
        let new_db = {
            let session = runtime.lock().unwrap();
            crate::protection::lifecycle::remove_protection(&paths.config_path, &id, &old_db, &session.store, "old password 123", now()).unwrap()
        };

        close_after_failed_reopen(&paths, &runtime, &id, Some(7), &new_db, Committed::ProtectionOff);

        assert!(matches!(runtime.status(), RuntimeStatus::NoProfileOpen));
        assert_eq!(runtime.gate_notice().as_deref(), Some(PROTECTION_REMOVED_REOPEN_FAILED));
        crate::protection::lifecycle::complete_committed_removal(&paths.config_path).unwrap();
        assert!(!old_db.exists());
    }

    #[test]
    fn a_failed_open_after_recovery_from_the_lock_screen_keeps_the_lock_screen() {
        let dir = temp_dir("recovery");
        let (id, _old_db, paths, runtime) = open_protected(&dir, "old password 123");
        runtime.lock_profile(&id);

        close_after_failed_reopen(&paths, &runtime, &id, None, &dir.join("new.db"), Committed::Password);

        assert!(matches!(runtime.status(), RuntimeStatus::Locked { profile_id } if profile_id == id));
        assert_eq!(runtime.gate_notice().as_deref(), Some(PASSWORD_SAVED_REOPEN_FAILED));
    }
}
