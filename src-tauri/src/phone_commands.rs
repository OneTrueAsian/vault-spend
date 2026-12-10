//! Phone app IPC for pairing with a computer. None of these returns the device token.
use crate::mobile::{
    client::PairingText,
    pairing::{Phone, Progress, SendError},
    secrets::OsSecrets,
};
use crate::{
    commands::{AppState, AppStateHandle},
    config::AppPaths,
    device_settings::DeviceSettingsStore,
    mobile::install::{copy_path, install, nothing_waiting},
    mobile::sync,
};
use budget_core::{
    protection::keyfile::key_file_path_for,
    store::sync::{SyncBatchItem, SyncChoice, SyncEntry, SyncUnsent},
};
use std::{
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};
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

#[derive(Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Synced {
    /// A new copy is in place, so the page has to start again.
    replaced: bool,
    /// Changes held for a decision, and those waiting behind them.
    waiting: Vec<SyncBatchItem>,
    /// Changes the computer can never take, so the person can read them before giving them up.
    unsent: Vec<SyncUnsent>,
}

/// What this phone holds now, read before anything is asked of the computer.
struct Held {
    entries: Vec<SyncEntry>,
    copy_id: Option<String>,
}

/// Reads the copy's unsent changes, refusing when they can't be checked.
fn held(app: &tauri::AppHandle) -> Result<Held, String> {
    let paths = app.state::<AppPaths>();
    let runtime = app.state::<AppStateHandle>();
    let copy = copy_path(&paths.config_path);
    let current = paths.db_path.lock().map_err(|_| "db path poisoned")?.clone();
    let session = (current == copy).then(|| runtime.lock()).transpose()?;
    nothing_else_waiting(&copy, session.as_ref().map(|s| &s.store))
}

fn nothing_else_waiting(copy: &Path, open: Option<&budget_core::store::Store>) -> Result<Held, String> {
    use budget_core::store::{DatabaseKey, Store};
    let from = |store: &Store, entries| {
        let scope = store.issued_sync_scope().map_err(|e| e.to_string())?;
        Ok(Held {
            entries,
            copy_id: scope.map(|s| s.identity.copy_id),
        })
    };
    if let Some(store) = open {
        return from(store, sync::pending(store)?);
    }
    // A copy that isn't open can't be sent from, so it must have nothing waiting.
    nothing_waiting(copy, None)?;
    match Store::open_with_key(copy, DatabaseKey::Plaintext) {
        Ok(store) => from(&store, Vec::new()),
        Err(_) => Ok(Held {
            entries: Vec::new(),
            copy_id: None,
        }),
    }
}

/// One sync or discard at a time.
static RUNNING: AtomicBool = AtomicBool::new(false);

/// Sends this phone's changes, then replaces its copy with the computer's. `automatic` is the run on
/// opening the app, which only refreshes a copy that is already open. `choices` answers conflicts
/// reported by an earlier run.
#[tauri::command]
pub async fn phone_sync(app: tauri::AppHandle, phone: State<'_, Phone>, automatic: bool, choices: Option<Vec<SyncChoice>>) -> Result<Synced, String> {
    let nothing = Synced::default();
    if automatic {
        let paths = app.state::<AppPaths>();
        let current = paths.db_path.lock().map_err(|_| "db path poisoned")?.clone();
        let open = app.state::<AppStateHandle>().is_open();
        if !open || current != copy_path(&paths.config_path) || !phone.paired()? {
            return Ok(nothing);
        }
    }
    if RUNNING.swap(true, Ordering::SeqCst) {
        return Ok(nothing);
    }
    let result = sync_now(&app, &phone, choices.unwrap_or_default()).await;
    RUNNING.store(false, Ordering::SeqCst);
    result
}

async fn sync_now(app: &tauri::AppHandle, phone: &Phone, choices: Vec<SyncChoice>) -> Result<Synced, String> {
    let mut now = held(app)?;
    while !now.entries.is_empty() {
        let reply = match phone.send_changes(std::mem::take(&mut now.entries), choices.clone()).await {
            Ok(reply) => reply,
            Err(SendError::NotAdmitted) => {
                return Ok(Synced {
                    unsent: with_copy(app, |store| store.describe_pending_sync_changes().map_err(|e| e.to_string()))?,
                    ..Synced::default()
                })
            }
            Err(SendError::Other(message)) => return Err(message),
        };
        if reply.answers.is_empty() {
            return Err("Your computer didn't answer for these changes. They are still saved on this phone.".into());
        }
        let (waiting, left) = with_copy(app, |store| Ok((sync::acknowledge(store, &reply)?, sync::pending(store)?)))?;
        // Send again only while that gets somewhere; what is held stays until the person decides.
        if waiting.len() == reply.answers.len() {
            return Ok(Synced {
                waiting,
                ..Synced::default()
            });
        }
        now.entries = left;
    }
    let copy = phone.fetch_copy(now.copy_id).await?;
    replace(app, &copy)?;
    Ok(Synced {
        replaced: true,
        ..Synced::default()
    })
}

/// Runs `work` on the copy from the computer, which must be the open profile.
fn with_copy<T>(app: &tauri::AppHandle, work: impl FnOnce(&budget_core::store::Store) -> Result<T, String>) -> Result<T, String> {
    let paths = app.state::<AppPaths>();
    let runtime = app.state::<AppStateHandle>();
    let session = runtime.lock()?;
    if *paths.db_path.lock().map_err(|_| "db path poisoned")? != copy_path(&paths.config_path) {
        return Err("The open profile changed. Sync again from the copy from your computer.".into());
    }
    work(&session.store)
}

/// Gives up the changes the computer can't accept and takes its copy instead. Only offered after the
/// computer has refused them, and only on the person's say-so.
#[tauri::command]
pub async fn phone_discard_changes(app: tauri::AppHandle, phone: State<'_, Phone>) -> Result<Synced, String> {
    if RUNNING.swap(true, Ordering::SeqCst) {
        return Ok(Synced::default());
    }
    let result = async {
        // Ask for the copy first: if the computer can't be reached, nothing is given up.
        let copy = phone.fetch_copy(None).await?;
        with_copy(&app, |store| store.discard_pending_sync_changes().map_err(|e| e.to_string()))?;
        replace(&app, &copy)?;
        Ok(Synced {
            replaced: true,
            ..Synced::default()
        })
    }
    .await;
    RUNNING.store(false, Ordering::SeqCst);
    result
}

/// Puts a downloaded copy in place and opens it. A protected profile is left at its password screen,
/// unless it was open and its password hasn't changed.
fn replace(app: &tauri::AppHandle, copy: &crate::mobile::copy::Copy) -> Result<(), String> {
    let paths = app.state::<AppPaths>();
    let runtime = app.state::<AppStateHandle>();
    let target = copy_path(&paths.config_path);
    let current = paths.db_path.lock().map_err(|_| "db path poisoned")?.clone();
    // Held from the swap until the new copy is open, so nothing writes to the previous file meanwhile.
    let mut session = runtime.lock()?;
    let open = (current == target).then_some(&session.store);
    let kept_key = open.and_then(|store| {
        let key_file = std::fs::read(key_file_path_for(&target)).ok()?;
        (Some(key_file) == copy.key_file).then(|| store.db_key_bytes().map(|key| zeroize::Zeroizing::new(*key)))?
    });
    let installed = install(&paths.config_path, &current, copy, open)?;
    let opened = match (&kept_key, installed.protected) {
        (_, false) => Some(AppState::open(&installed.db_path)?),
        (Some(key), true) => AppState::open_with_key(&installed.db_path, budget_core::store::DatabaseKey::Raw(key)).ok(),
        (None, true) => None,
    };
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

/// Whether the open data is a copy whose changes go back to the computer.
#[tauri::command]
pub fn phone_records_changes(runtime: State<'_, AppStateHandle>) -> bool {
    runtime
        .lock()
        .ok()
        .and_then(|session| session.store.records_changes().ok())
        .unwrap_or(false)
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
