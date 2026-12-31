//! Core categorization/learning engine for Vault Spend. No Tauri/webview
//! dependencies here on purpose, so `cargo test -p budget_core` stays fast.

pub mod categorizer;
pub mod classifier;
pub mod comparisons;
pub mod csv_loader;
pub mod folder_import;
pub mod fsutil;
pub mod holding_import;
pub mod import_resolution;
pub mod importer;
pub mod learner;
pub mod mobile_snapshot;
pub use mobile_snapshot::MobileSnapshotV1;
pub mod models;
pub mod ofx_loader;
pub mod protection;
pub mod qif_loader;
pub mod receipts;
pub mod row_problem;
pub mod rules;
pub mod setup_import;
pub mod statement;
pub mod store;
pub mod update_manifest;
pub mod xlsx_loader;

pub fn version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}
