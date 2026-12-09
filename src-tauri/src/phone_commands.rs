//! Phone app IPC for pairing with a computer. None of these returns the device token.
use crate::mobile::{
    client::PairingText,
    pairing::{Phone, Progress},
    secrets::OsSecrets,
};
use std::{path::Path, sync::Arc};
use tauri::State;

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
