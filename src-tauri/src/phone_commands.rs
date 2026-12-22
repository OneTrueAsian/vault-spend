//! Phone app IPC for pairing with a computer. None of these returns the device token.
use crate::mobile::{
    client::PairingText,
    pairing::{Phone, Progress},
    phone_sync::{self, Held, Local, Memory, Synced},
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
pub async fn phone_pair_check(phone: State<'_, Phone>, syncing: State<'_, Syncing>) -> Result<Progress, String> {
    let progress = phone.check().await?;
    if progress == Progress::Paired {
        // Nothing learned from an earlier pairing holds for this one.
        *syncing.0.lock().await = Memory::default();
    }
    Ok(progress)
}
#[tauri::command]
pub fn phone_paired(phone: State<'_, Phone>) -> Result<bool, String> {
    phone.paired()
}
#[tauri::command]
pub async fn phone_forget(phone: State<'_, Phone>, syncing: State<'_, Syncing>) -> Result<bool, String> {
    let mut memory = syncing.0.lock().await;
    *memory = Memory::default();
    phone.forget().await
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

/// One sync, discard or copy swap at a time, and what earlier syncs learned.
#[derive(Default)]
pub struct Syncing(tokio::sync::Mutex<Memory>);

struct OnPhone<'a>(&'a tauri::AppHandle);
impl Local for OnPhone<'_> {
    fn held(&self) -> Result<Held, String> {
        held(self.0)
    }
    fn acknowledge(&self, reply: &sync::Reply) -> Result<(Vec<SyncBatchItem>, Vec<SyncEntry>), String> {
        with_copy(self.0, |store| Ok((sync::acknowledge(store, reply)?, sync::pending(store)?)))
    }
    fn unsent(&self) -> Result<Vec<SyncUnsent>, String> {
        with_copy(self.0, |store| store.describe_pending_sync_changes().map_err(|e| e.to_string()))
    }
    fn replace(&self, copy: &crate::mobile::copy::Copy) -> Result<(), String> {
        replace(self.0, copy)
    }
}

/// Whether the copy from the computer is the profile that is open.
fn copy_is_open(app: &tauri::AppHandle) -> Result<bool, String> {
    let paths = app.state::<AppPaths>();
    let current = paths.db_path.lock().map_err(|_| "db path poisoned")?.clone();
    Ok(app.state::<AppStateHandle>().is_open() && current == copy_path(&paths.config_path))
}

/// Sends this phone's changes, then gets the computer's copy. `automatic` is the timer while the app
/// is open: it only refreshes a copy that is already open, and `phone_apply` puts that copy in place.
/// `choices` answers conflicts reported by an earlier run.
#[tauri::command]
pub async fn phone_sync(
    app: tauri::AppHandle,
    phone: State<'_, Phone>,
    syncing: State<'_, Syncing>,
    automatic: bool,
    choices: Option<Vec<SyncChoice>>,
) -> Result<Synced, String> {
    // The timer leaves a run in progress alone. What the person asked for waits for it.
    let mut memory = if automatic {
        if !copy_is_open(&app)? || !phone.paired()? {
            return Ok(Synced::default());
        }
        let Ok(memory) = syncing.0.try_lock() else {
            return Ok(Synced::default());
        };
        memory
    } else {
        syncing.0.lock().await
    };
    phone_sync::run(&OnPhone(&app), &phone, &mut memory, automatic, choices.unwrap_or_default()).await
}

/// Puts the copy that `phone_sync` downloaded in place, once the person isn't in the middle of anything.
#[tauri::command]
pub async fn phone_apply(app: tauri::AppHandle, phone: State<'_, Phone>, syncing: State<'_, Syncing>) -> Result<Synced, String> {
    let mut memory = syncing.0.lock().await;
    if !copy_is_open(&app)? || !phone.paired()? {
        return Ok(Synced::default());
    }
    phone_sync::apply(&OnPhone(&app), &phone, &mut memory)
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
pub async fn phone_discard_changes(app: tauri::AppHandle, phone: State<'_, Phone>, syncing: State<'_, Syncing>) -> Result<Synced, String> {
    let mut memory = syncing.0.lock().await;
    // Ask for the copy first: if the computer can't be reached, nothing is given up.
    let open = phone.look().await?;
    let copy = phone.fetch_copy(&open, None).await.map_err(|e| e.to_string())?;
    with_copy(&app, |store| store.discard_pending_sync_changes().map_err(|e| e.to_string()))?;
    replace(&app, &copy)?;
    phone.remember_profile(&open.id)?;
    *memory = Memory::default();
    Ok(Synced {
        replaced: true,
        ..Synced::default()
    })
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
