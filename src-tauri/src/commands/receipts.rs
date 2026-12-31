//! Commands: adding, viewing, saving and removing the receipts on a transaction (VS-47).
//!
//! The slow ones are async, so reading, shrinking and drawing don't hold the profile. The stale-request guard
//! is a thread-local that async work loses, so they take the page's session revision and check it every time
//! they take the lock.

use super::AppStateHandle;
use crate::runtime::OpenSession;
use base64::Engine;
use budget_core::receipts::{pdf_page_count, prepare_receipt, render_pdf_page, PreparedReceipt, ReceiptError, ReceiptKind, MAX_SOURCE_PHOTO_BYTES};
use budget_core::store::{ReceiptInfo, Store};
use std::io::Read;
use std::path::{Path, PathBuf};

const PHONE_REFUSAL: &str = "Receipts stay on your computer.";
const UNREADABLE: &str = "That file couldn't be read.";
const NOT_SAVED_COPY: &str = "The copy couldn't be saved. Check that the folder can be written to.";

#[derive(Debug, serde::Serialize)]
pub struct ReceiptPreview {
    pub page_count: usize,
    pub data_url: String,
}

fn refuse_on_phone(store: &Store) -> Result<(), String> {
    let copy = store.view_only_since().map_err(|e| e.to_string())?.is_some() || store.records_changes().map_err(|e| e.to_string())?;
    if copy {
        return Err(PHONE_REFUSAL.to_string());
    }
    Ok(())
}

/// The open profile, only if it is still the one the page asked about.
fn same_session(runtime: &AppStateHandle, expected: u64) -> Result<OpenSession<'_>, String> {
    let session = runtime.lock()?;
    if runtime.current_revision() != expected {
        return Err("STALE_PROFILE: This request belongs to a previous profile session.".to_string());
    }
    refuse_on_phone(&session.store)?;
    Ok(session)
}

async fn off_the_lock<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|e| e.to_string())?
}

/// The picked file, never reading more than the largest one that could be accepted.
fn read_source(path: &Path) -> Result<Vec<u8>, String> {
    let unreadable = |e: std::io::Error| crate::error_detail::with_detail(UNREADABLE, format_args!("{e}"));
    let file = std::fs::File::open(path).map_err(unreadable)?;
    let mut bytes = Vec::new();
    file.take(MAX_SOURCE_PHOTO_BYTES as u64 + 1).read_to_end(&mut bytes).map_err(unreadable)?;
    if bytes.len() > MAX_SOURCE_PHOTO_BYTES {
        let photo = matches!(ReceiptKind::of(&bytes), Some(ReceiptKind::Jpeg | ReceiptKind::Png));
        return Err(if photo { ReceiptError::PhotoTooBig } else { ReceiptError::TooBig }.to_string());
    }
    Ok(bytes)
}

fn save_prepared(runtime: &AppStateHandle, expected: u64, transaction_id: i64, name: &str, file: &PreparedReceipt) -> Result<ReceiptInfo, String> {
    let session = same_session(runtime, expected)?;
    session
        .store
        .add_receipt(transaction_id, name, file, chrono::Local::now().naive_local())
        .map_err(|e| e.to_string())
}

async fn add_from_path(runtime: &AppStateHandle, transaction_id: i64, path: PathBuf, expected: u64) -> Result<ReceiptInfo, String> {
    drop(same_session(runtime, expected)?);
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let file = off_the_lock(move || prepare_receipt(read_source(&path)?).map_err(|e| e.to_string())).await?;
    save_prepared(runtime, expected, transaction_id, &name, &file)
}

async fn preview_of(runtime: &AppStateHandle, receipt_id: i64, page: usize, expected: u64) -> Result<ReceiptPreview, String> {
    let (receipt, content) = same_session(runtime, expected)?
        .store
        .receipt_content(receipt_id)
        .map_err(|e| e.to_string())?;
    let preview = off_the_lock(move || {
        let (page_count, kind, picture) = if receipt.kind == ReceiptKind::Pdf.as_str() {
            let pages = pdf_page_count(&content).map_err(|e| e.to_string())?;
            (pages, "png", render_pdf_page(&content, page).map_err(|e| e.to_string())?)
        } else {
            (1, if receipt.kind == ReceiptKind::Png.as_str() { "png" } else { "jpeg" }, content)
        };
        let encoded = base64::engine::general_purpose::STANDARD.encode(picture);
        Ok(ReceiptPreview {
            page_count,
            data_url: format!("data:image/{kind};base64,{encoded}"),
        })
    })
    .await?;
    // The profile may have locked or changed while the page was being drawn.
    drop(same_session(runtime, expected)?);
    Ok(preview)
}

async fn save_copy(runtime: &AppStateHandle, receipt_id: i64, destination: PathBuf, expected: u64) -> Result<(), String> {
    let (receipt, content) = same_session(runtime, expected)?
        .store
        .receipt_content(receipt_id)
        .map_err(|e| e.to_string())?;
    let endings = [ReceiptKind::Jpeg, ReceiptKind::Png, ReceiptKind::Pdf]
        .into_iter()
        .find(|kind| kind.as_str() == receipt.kind)
        .ok_or_else(|| ReceiptError::Damaged.to_string())?
        .extensions();
    // Holding to the file's own ending means a data file can't be picked and overwritten.
    let ending = destination
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    if !endings.contains(&ending.as_str()) {
        return Err(format!("Save it with a .{} file name.", endings[0]));
    }
    off_the_lock(move || std::fs::write(&destination, content).map_err(|e| crate::error_detail::with_detail(NOT_SAVED_COPY, format_args!("{e}"))))
        .await
}

fn remove(runtime: &AppStateHandle, receipt_id: i64) -> Result<(), String> {
    let session = runtime.lock()?;
    refuse_on_phone(&session.store)?;
    session.store.remove_receipt(receipt_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn add_receipt(
    transaction_id: i64,
    path: String,
    expected_session_revision: u64,
    state: tauri::State<'_, AppStateHandle>,
) -> Result<ReceiptInfo, String> {
    add_from_path(&state, transaction_id, PathBuf::from(path), expected_session_revision).await
}

#[tauri::command]
pub async fn receipt_preview(
    receipt_id: i64,
    page: usize,
    expected_session_revision: u64,
    state: tauri::State<'_, AppStateHandle>,
) -> Result<ReceiptPreview, String> {
    preview_of(&state, receipt_id, page, expected_session_revision).await
}

#[tauri::command]
pub async fn save_receipt_copy(
    receipt_id: i64,
    destination: String,
    expected_session_revision: u64,
    state: tauri::State<'_, AppStateHandle>,
) -> Result<(), String> {
    save_copy(&state, receipt_id, PathBuf::from(destination), expected_session_revision).await
}

#[tauri::command]
pub fn list_receipts(transaction_id: i64, state: tauri::State<AppStateHandle>) -> Result<Vec<ReceiptInfo>, String> {
    state.lock()?.store.list_receipts(transaction_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn transaction_ids_with_receipts(state: tauri::State<AppStateHandle>) -> Result<Vec<i64>, String> {
    state.lock()?.store.transaction_ids_with_receipts().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn remove_receipt(receipt_id: i64, state: tauri::State<AppStateHandle>) -> Result<(), String> {
    remove(&state, receipt_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::AppState;
    use budget_core::models::{AccountType, Transaction};
    use std::path::{Path, PathBuf};

    const PNG_1X1: &[u8] = &[
        0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00,
        0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xDE, 0x00, 0x00, 0x00, 0x0C, 0x49, 0x44, 0x41, 0x54, 0x08, 0xD7, 0x63, 0xF8, 0xCF,
        0xC0, 0x00, 0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xDD, 0x8D, 0xB0, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
    ];

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("vaultspend-receipts-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("profile")).unwrap();
        dir
    }

    fn state(path: &Path) -> AppState {
        AppState::open(path).unwrap()
    }

    /// An open profile with one transaction, and that transaction's id.
    fn open_profile(dir: &Path) -> (AppStateHandle, i64) {
        let opened = state(&dir.join("profile").join("vaultspend.db"));
        let account = opened.store.get_or_create_account("Checking", AccountType::Checking).unwrap();
        let row = Transaction {
            date: "2026-09-20".parse().unwrap(),
            description: "Corner Hardware".to_string(),
            amount: "-42.17".parse().unwrap(),
            category: None,
        };
        let transaction = opened.store.save_transactions_with_ids(account, &[row]).unwrap()[0];
        let runtime = AppStateHandle::no_profile_open();
        runtime.install(opened);
        (runtime, transaction)
    }

    fn picture(dir: &Path) -> PathBuf {
        let path = dir.join("corner hardware.png");
        std::fs::write(&path, PNG_1X1).unwrap();
        path
    }

    fn add(runtime: &AppStateHandle, transaction: i64, path: &Path) -> Result<budget_core::store::ReceiptInfo, String> {
        let revision = runtime.current_revision();
        tauri::async_runtime::block_on(add_from_path(runtime, transaction, path.to_path_buf(), revision))
    }

    fn entries(dir: &Path) -> Vec<String> {
        let mut names: Vec<String> = std::fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }

    #[test]
    fn adds_lists_and_previews_without_temporary_files() {
        let dir = temp_dir("happy");
        let (runtime, transaction) = open_profile(&dir);
        let before = entries(&dir.join("profile"));
        let added = add(&runtime, transaction, &picture(&dir)).unwrap();
        assert_eq!((added.name.as_str(), added.kind.as_str()), ("corner hardware.png", "png"));

        let revision = runtime.current_revision();
        let preview = tauri::async_runtime::block_on(preview_of(&runtime, added.id, 0, revision)).unwrap();
        assert_eq!(preview.page_count, 1);
        assert!(preview.data_url.starts_with("data:image/png;base64,"), "{}", preview.data_url);
        assert_eq!(entries(&dir.join("profile")), before);
    }

    #[test]
    fn source_file_is_read_with_a_bound() {
        let dir = temp_dir("bound");
        let path = dir.join("huge.jpg");
        let file = std::fs::File::create(&path).unwrap();
        file.set_len(10 * 1024 * 1024 * 1024).unwrap();
        // Reading all 10 GB would exhaust memory long before returning.
        assert_eq!(read_source(&path).err().as_deref(), Some("That file is over 10 MB."));
    }

    #[test]
    fn missing_file_is_a_plain_error() {
        let dir = temp_dir("missing");
        let (runtime, transaction) = open_profile(&dir);
        let error = add(&runtime, transaction, &dir.join("nothing.jpg")).unwrap_err();
        assert!(error.starts_with("That file couldn't be read."), "{error}");
    }

    #[test]
    fn switch_before_first_lock_is_refused() {
        let dir = temp_dir("switch-before");
        let (runtime, transaction) = open_profile(&dir);
        let old = runtime.current_revision();
        runtime.install(state(&dir.join("profile").join("other.db")));
        let error = tauri::async_runtime::block_on(add_from_path(&runtime, transaction, picture(&dir), old)).unwrap_err();
        assert!(error.starts_with("STALE_PROFILE"), "{error}");
    }

    #[test]
    fn switch_during_processing_saves_nothing() {
        let dir = temp_dir("switch-during");
        let (runtime, transaction) = open_profile(&dir);
        let old = runtime.current_revision();
        let file = budget_core::receipts::prepare_receipt(PNG_1X1.to_vec()).unwrap();
        let second = state(&dir.join("profile").join("other.db"));
        runtime.install(second);
        let error = save_prepared(&runtime, old, transaction, "a.png", &file).unwrap_err();
        assert!(error.starts_with("STALE_PROFILE"), "{error}");
        assert!(runtime.lock().unwrap().store.transaction_ids_with_receipts().unwrap().is_empty());
    }

    #[test]
    fn phone_copy_refuses_receipt_commands() {
        let dir = temp_dir("phone");
        let (runtime, transaction) = open_profile(&dir);
        let receipt = add(&runtime, transaction, &picture(&dir)).unwrap().id;
        let copy = dir.join("profile").join("phone.db");
        runtime.lock().unwrap().store.export_phone_copy(&copy).unwrap();
        runtime.install(state(&copy));

        let refused = "Receipts stay on your computer.";
        let revision = runtime.current_revision();
        assert_eq!(add(&runtime, transaction, &picture(&dir)).unwrap_err(), refused);
        assert_eq!(
            tauri::async_runtime::block_on(preview_of(&runtime, receipt, 0, revision)).err().unwrap(),
            refused
        );
        assert_eq!(
            tauri::async_runtime::block_on(save_copy(&runtime, receipt, dir.join("x.png"), revision)).unwrap_err(),
            refused
        );
        assert_eq!(remove(&runtime, receipt).unwrap_err(), refused);
    }

    #[test]
    fn save_copy_writes_the_stored_bytes_and_refuses_a_wrong_ending() {
        let dir = temp_dir("save");
        let (runtime, transaction) = open_profile(&dir);
        let receipt = add(&runtime, transaction, &picture(&dir)).unwrap().id;
        let revision = runtime.current_revision();
        let save = |to: PathBuf| tauri::async_runtime::block_on(save_copy(&runtime, receipt, to, revision));

        let data_file = dir.join("profile").join("vaultspend.db");
        let before = std::fs::metadata(&data_file).unwrap().len();
        assert_eq!(save(data_file.clone()).unwrap_err(), "Save it with a .png file name.");
        assert_eq!(std::fs::metadata(&data_file).unwrap().len(), before);

        let target = dir.join("kept.PNG");
        save(target.clone()).unwrap();
        let stored = runtime.lock().unwrap().store.receipt_content(receipt).unwrap().1;
        assert_eq!(std::fs::read(target).unwrap(), stored);
    }

    #[test]
    fn removes_a_receipt() {
        let dir = temp_dir("remove");
        let (runtime, transaction) = open_profile(&dir);
        let receipt = add(&runtime, transaction, &picture(&dir)).unwrap().id;
        remove(&runtime, receipt).unwrap();
        assert!(runtime.lock().unwrap().store.list_receipts(transaction).unwrap().is_empty());
    }
}
