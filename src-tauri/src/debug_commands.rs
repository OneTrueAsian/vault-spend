//! Test-only surface that must never compile into a release build. `debug_process_id` lets an e2e
//! test learn the exact OS process id of the running app — `tauri-driver` launches the app as its
//! own child, so nothing else hands a test that PID, and the crash-recovery tests (Task 9) need to
//! kill this exact process, never one found by name (which could hit the owner's own installed copy).
use tauri::Manager;

// Uses the existing disposable-fixture boundary, and additionally refuses a relocated/external active profile.
pub(crate) fn retirement_fixture_paths_allowed(
    directory: Option<&std::path::Path>,
    config_path: &std::path::Path,
    database: &std::path::Path,
) -> bool {
    let Some(directory) = directory.and_then(|p| p.canonicalize().ok()).filter(|p| p.is_dir()) else {
        return false;
    };
    let Some(config_directory) = config_path.parent().and_then(|p| p.canonicalize().ok()) else {
        return false;
    };
    let Some(database) = database.canonicalize().ok().filter(|p| p.is_file()) else {
        return false;
    };
    directory == config_directory && database.starts_with(&directory)
}

/// Authorizes only a debug fixture whose current profile still belongs to its managed data directory.
/// Returns no paths, account data or capability to run arbitrary commands; the frontend hook rechecks every operation.
#[cfg(debug_assertions)]
#[tauri::command]
pub fn debug_retirement_fixture_allowed(paths: tauri::State<crate::config::AppPaths>) -> bool {
    let directory = std::env::var_os("VAULTSPEND_DB_DIR").map(std::path::PathBuf::from);
    let database = paths.db_path.lock().unwrap_or_else(|e| e.into_inner());
    retirement_fixture_paths_allowed(directory.as_deref(), &paths.config_path, &database)
}

#[cfg(test)]
mod short_password_fixture_tests {
    use super::short_password_fixture_allowed;

    #[test]
    fn the_short_password_fixture_needs_a_short_password_and_a_disposable_profile() {
        let root = std::env::temp_dir().join(format!("vaultspend-short-password-guard-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("vaultspend.db"), []).unwrap();
        let config = root.join("config.json");
        let database = root.join("vaultspend.db");
        assert!(short_password_fixture_allowed("short", Some(&root), &config, &database));
        assert!(!short_password_fixture_allowed(
            "a password of twelve or more",
            Some(&root),
            &config,
            &database
        ));
        assert!(!short_password_fixture_allowed("short", None, &config, &database));
        assert!(!short_password_fixture_allowed("short", Some(&root.join("missing")), &config, &database));
        std::fs::remove_dir_all(&root).unwrap();
    }
}

#[cfg(test)]
mod retirement_fixture_tests {
    use super::retirement_fixture_paths_allowed;
    use std::path::PathBuf;

    struct Fixture(PathBuf);
    impl Fixture {
        fn new() -> Self {
            let nonce = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
            let root = std::env::temp_dir().join(format!("vaultspend-retirement-guard-{}-{nonce}", std::process::id()));
            std::fs::create_dir_all(root.join("profiles")).unwrap();
            std::fs::write(root.join("vaultspend.db"), []).unwrap();
            std::fs::write(root.join("profiles").join("second.db"), []).unwrap();
            Self(root)
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            assert!(self.0.starts_with(std::env::temp_dir()));
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn retirement_fixture_allows_only_the_matching_disposable_root_and_its_current_database() {
        let fixture = Fixture::new();
        let root = &fixture.0;
        assert!(retirement_fixture_paths_allowed(
            Some(root),
            &root.join("config.json"),
            &root.join("vaultspend.db")
        ));
        assert!(retirement_fixture_paths_allowed(
            Some(root),
            &root.join("config.json"),
            &root.join("profiles/second.db")
        ));
        assert!(retirement_fixture_paths_allowed(
            Some(&root.join("profiles/..")),
            &root.join("config.json"),
            &root.join("vaultspend.db")
        ));
    }

    #[test]
    fn retirement_fixture_denies_no_env_missing_root_mismatched_config_and_relocated_database() {
        let fixture = Fixture::new();
        let other = Fixture::new();
        let root = &fixture.0;
        assert!(!retirement_fixture_paths_allowed(
            None,
            &root.join("config.json"),
            &root.join("vaultspend.db")
        ));
        assert!(!retirement_fixture_paths_allowed(
            Some(&root.join("missing")),
            &root.join("config.json"),
            &root.join("vaultspend.db")
        ));
        assert!(!retirement_fixture_paths_allowed(
            Some(root),
            &other.0.join("config.json"),
            &root.join("vaultspend.db")
        ));
        assert!(!retirement_fixture_paths_allowed(
            Some(root),
            &root.join("config.json"),
            &other.0.join("vaultspend.db")
        ));
        assert!(!retirement_fixture_paths_allowed(
            Some(root),
            &root.join("config.json"),
            &root.join("missing.db")
        ));
    }
}

/// Runs the real reminder worker with only OS delivery replaced. No payloads are retained
/// globally, and neither this command nor its caller is registered in release builds.
#[cfg(debug_assertions)]
#[tauri::command]
pub fn debug_check_reminders(today: String, app: tauri::AppHandle) -> Result<Vec<String>, String> {
    let today = today.parse::<chrono::NaiveDate>().map_err(|_| "Invalid reminder date.".to_string())?;
    let mut sent = Vec::new();
    crate::background::run_reminder_check(
        &app.state::<crate::commands::AppStateHandle>(),
        &app.state::<crate::config::AppPaths>(),
        &app.state::<crate::device_settings::DeviceSettingsStore>(),
        today,
        |body| {
            sent.push(body.to_owned());
            Ok(())
        },
    )?;
    Ok(sent)
}
#[cfg(debug_assertions)]
#[tauri::command]
pub fn debug_check_alerts(today: String, app: tauri::AppHandle) -> Result<Vec<String>, String> {
    let today = today.parse::<chrono::NaiveDate>().map_err(|_| "Invalid reminder date.".to_string())?;
    let mut sent = Vec::new();
    crate::alerts::run_alert_check(
        &app.state::<crate::commands::AppStateHandle>(),
        &app.state::<crate::config::AppPaths>(),
        &app.state::<crate::device_settings::DeviceSettingsStore>(),
        today,
        |title, body| {
            sent.push(format!("{title}: {body}"));
            Ok(())
        },
    )?;
    Ok(sent)
}
#[cfg(debug_assertions)]
#[tauri::command]
pub fn debug_process_id() -> u32 {
    std::process::id()
}

/// Debug-build-only probe used by compiled-app E2E until the real recovery flow lands in Task 5.
/// It returns only a boolean and never logs or serializes the recovery code or unwrapped key.
#[cfg(debug_assertions)]
#[tauri::command]
pub fn debug_recovery_code_unlocks(code: String, paths: tauri::State<crate::config::AppPaths>) -> Result<bool, String> {
    let db_path = paths.db_path.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let key_file =
        budget_core::protection::keyfile::KeyFile::read(&budget_core::protection::keyfile::key_file_path_for(&db_path)).map_err(|e| e.to_string())?;
    let parsed = match budget_core::protection::recovery::RecoveryCode::parse(&code) {
        Ok(code) => code,
        Err(_) => return Ok(false),
    };
    Ok(key_file.unlock_with_recovery(&parsed).is_ok())
}

/// Whether the short-password fixture may run: the password must really be one the rule now refuses (a
/// compliant one would be made through the real flow), and the open profile must belong to the managed
/// disposable data directory.
#[cfg(debug_assertions)]
pub(crate) fn short_password_fixture_allowed(
    password: &str,
    directory: Option<&std::path::Path>,
    config_path: &std::path::Path,
    database: &std::path::Path,
) -> bool {
    crate::protection::password_rules::below_minimum(password) && retirement_fixture_paths_allowed(directory, config_path, database)
}

/// Turns protection on for the open disposable profile with a password the real flow no longer accepts, so
/// E2E can reach the post-unlock password nudge. Never registered in release builds.
#[cfg(debug_assertions)]
#[tauri::command]
pub fn debug_enable_protection_short_password(
    password: String,
    app: tauri::AppHandle,
    paths: tauri::State<crate::config::AppPaths>,
    runtime: tauri::State<crate::commands::AppStateHandle>,
) -> Result<(), String> {
    let directory = std::env::var_os("VAULTSPEND_DB_DIR").map(std::path::PathBuf::from);
    let database = paths.db_path.lock().unwrap_or_else(|e| e.into_inner()).clone();
    if !short_password_fixture_allowed(&password, directory.as_deref(), &paths.config_path, &database) {
        return Err("A disposable profile and a short password are required.".into());
    }
    crate::protection_commands::enable_profile_protection_unchecked(
        password,
        budget_core::protection::recovery::RecoveryCode::generate(),
        app,
        paths,
        runtime,
    )
    .map(|_| ())
}

/// Saves an identity made the pre-1.3.4 way (unconstrained root) in the disposable mobile secret store.
#[cfg(debug_assertions)]
#[tauri::command]
pub fn debug_seed_outdated_mobile_identity(service: tauri::State<'_, crate::mobile::server::MobileService>) -> Result<(), String> {
    service.seed_outdated_identity_fixture()
}

/// Advances only the managed automatic-lock clock. This deterministic seam is compiled out of
/// release builds and lets desktop E2E prove warning/cancellation/expiry without changing release
/// timeout choices or waiting a real minute.
#[cfg(debug_assertions)]
#[tauri::command]
pub fn debug_advance_auto_lock(seconds: u64, app: tauri::AppHandle) -> Result<(), String> {
    crate::auto_lock::advance_debug_clock(&app, seconds)
}

/// Routes a synthetic native-window cause through the production decision and lock coordinator.
/// This is debug-only so desktop E2E can be deterministic without stealing focus from other specs.
#[cfg(debug_assertions)]
#[tauri::command]
pub fn debug_apply_window_lock_trigger(trigger: String, app: tauri::AppHandle) -> Result<bool, String> {
    let trigger = match trigger.as_str() {
        "hidden_to_tray" => crate::auto_lock::WindowLockTrigger::HiddenToTray,
        "focus_lost" => crate::auto_lock::WindowLockTrigger::FocusLost,
        "focus_gained" => crate::auto_lock::WindowLockTrigger::FocusGained,
        "quit" => crate::auto_lock::WindowLockTrigger::Quit,
        _ => return Err("Unknown debug window-lock trigger.".to_string()),
    };
    crate::auto_lock::apply_window_lock_for_debug(&app, trigger)
}

/// Routes a synthetic workstation/session event through the production decision and lock
/// coordinator without locking or suspending the machine running desktop E2E.
#[cfg(debug_assertions)]
#[tauri::command]
pub fn debug_apply_system_session_event(event: String, app: tauri::AppHandle) -> Result<bool, String> {
    let event = match event.as_str() {
        "locked" => crate::auto_lock::SystemSessionEvent::Locked,
        "suspending" => crate::auto_lock::SystemSessionEvent::Suspending,
        "resumed" => crate::auto_lock::SystemSessionEvent::Resumed,
        _ => return Err("Unknown debug system-session event.".to_string()),
    };
    crate::auto_lock::apply_system_session_event_for_debug(&app, event)
}

/// Hides or restores the real main window so desktop E2E can complete a tray round trip without
/// automating the operating system's notification area. Returns the authoritative native state.
#[cfg(debug_assertions)]
#[tauri::command]
pub fn debug_set_main_window_visible(visible: bool, app: tauri::AppHandle) -> Result<bool, String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "The main window is unavailable.".to_string())?;
    if visible {
        window.show().map_err(|e| e.to_string())?;
        #[cfg(desktop)]
        window.unminimize().map_err(|e| e.to_string())?;
        window.set_focus().map_err(|e| e.to_string())?;
    } else {
        window.hide().map_err(|e| e.to_string())?;
    }
    window.is_visible().map_err(|e| e.to_string())
}

/// Public-asset HTTPS fixture with current-user protected keys, never registered in release.
#[cfg(debug_assertions)]
#[tauri::command]
pub async fn debug_start_mobile_asset_server(
    service: tauri::State<'_, crate::mobile::server::MobileService>,
) -> Result<(crate::mobile::server::MobileStatus, crate::mobile::server::PublicCertificate), String> {
    let service = service.inner().clone();
    tauri::async_runtime::spawn_blocking(move || service.start_test_fixture())
        .await
        .map_err(|_| "Test HTTPS could not start.".to_string())?
}

#[cfg(debug_assertions)]
#[tauri::command]
pub fn debug_quit_app(app: tauri::AppHandle) {
    app.exit(0);
}
#[cfg(debug_assertions)]
#[tauri::command]
pub fn debug_mobile_authorization_race(app: tauri::AppHandle, stage: String, action: String, target: String) -> Result<String, String> {
    crate::mobile::race::arm(app, stage, action, target)
}
#[cfg(debug_assertions)]
#[tauri::command]
pub fn debug_mobile_database_digest(app: tauri::AppHandle) -> Result<String, String> {
    use sha2::Digest;
    let directory = std::path::PathBuf::from(std::env::var_os("VAULTSPEND_DB_DIR").ok_or("Disposable data required")?);
    let paths = app.state::<crate::config::AppPaths>();
    if directory.canonicalize().ok() != paths.config_path.parent().and_then(|p| p.canonicalize().ok()) {
        return Err("Disposable data required".into());
    }
    let file = directory.join(format!("mobile-read-check-{}.db", crate::mobile::devices::random()?));
    app.state::<crate::runtime::AppRuntime>()
        .lock()?
        .store
        .backup_to(&file)
        .map_err(|_| "Test backup failed")?;
    let result = std::fs::read(&file)
        .map(|bytes| format!("{:x}", sha2::Sha256::digest(bytes)))
        .map_err(|_| "Test backup failed".into());
    let _ = std::fs::remove_file(file);
    result
}

#[cfg(debug_assertions)]
#[tauri::command]
pub async fn debug_start_mobile_setup_server(
    service: tauri::State<'_, crate::mobile::server::MobileService>,
) -> Result<crate::mobile::bootstrap::SetupInfo, String> {
    let service = service.inner().clone();
    tauri::async_runtime::spawn_blocking(move || service.start_test_setup_fixture())
        .await
        .map_err(|_| "Setup fixture unavailable.".to_string())?
}
