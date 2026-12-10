//! Phone app IPC for pairing with a computer. None of these returns the device token.
use crate::mobile::{
    client::PairingText,
    pairing::{Phone, Progress},
    secrets::OsSecrets,
};
use crate::{
    commands::{AppState, AppStateHandle},
    config::AppPaths,
    device_settings::DeviceSettingsStore,
    mobile::install::install,
};
use std::{path::Path, sync::Arc};
use tauri::{Manager, State};

pub fn phone(directory: &Path) -> Phone {
    Phone::new(Arc::new(OsSecrets::new(directory.join("paired-computer"))))
}

#[tauri::command]
pub async fn phone_pair_begin(phone: State<'_, Phone>, code: String, label: String) -> Result<(), String> {
    let pairing = PairingText::parse(&code).map_err(|_| "That isn't a Vault Spend pairing code. Copy a new one from your computer.")?;
    phone.begin(pairing, &label).await
}
#[tauri::command]
pub async fn phone_pair_check(phone: State<'_, Phone>) -> Result<Progress, String> {
    phone.check().await
}
#[tauri::command]
pub fn phone_paired(phone: State<'_, Phone>) -> Result<bool, String> {
    phone.paired()
}
#[tauri::command]
pub async fn phone_forget(phone: State<'_, Phone>) -> Result<bool, String> {
    phone.forget().await
}

/// Downloads the profile open on the computer, saves it on this phone and opens it. A protected
/// profile is left at its password screen. The page starts again afterwards.
#[tauri::command]
pub async fn phone_get_copy(app: tauri::AppHandle, phone: State<'_, Phone>) -> Result<(), String> {
    let copy = phone.fetch_copy().await?;
    let paths = app.state::<AppPaths>();
    let runtime = app.state::<AppStateHandle>();
    // Held while the files are swapped, so nothing is reading the previous copy.
    let mut session = runtime.lock()?;
    let current = paths.db_path.lock().map_err(|_| "db path poisoned")?.clone();
    let installed = install(&paths.config_path, &current, &copy)?;
    let opened = (!installed.protected).then(|| AppState::open(&installed.db_path)).transpose()?;
    crate::config::write_db_location_config(&paths.config_path, &installed.db_path).map_err(|e| e.to_string())?;
    *paths.db_path.lock().map_err(|_| "db path poisoned")? = installed.db_path.clone();
    paths.bump_generation();
    match opened {
        Some(state) => {
            session.replace(state);
            let device = app.state::<DeviceSettingsStore>();
            let now = chrono::Local::now().naive_local();
            let summary = crate::startup::after_profile_opened(&paths.config_path, &installed.db_path, &session.store, &device, now);
            runtime.set_notice(summary);
        }
        None => {
            drop(session);
            runtime.lock_profile(installed.id);
        }
    }
    Ok(())
}

/// When the open data was copied from the computer, or nothing for this phone's own data.
#[tauri::command]
pub fn phone_copy_date(runtime: State<'_, AppStateHandle>) -> Option<String> {
    runtime.lock().ok()?.store.view_only_since().ok().flatten()
}

/// Asks the phone to let Vault Spend show notifications; it only asks the person the first time.
#[tauri::command]
pub async fn phone_allow_notifications(app: tauri::AppHandle) -> Result<bool, String> {
    use tauri_plugin_notification::{NotificationExt, PermissionState};
    let state = app.notification().request_permission().map_err(|e| e.to_string())?;
    Ok(state == PermissionState::Granted)
}

#[tauri::command]
pub async fn phone_refresh_reminders(app: tauri::AppHandle) -> Result<(), String> {
    crate::background::refresh_phone_reminders(&app)
}
