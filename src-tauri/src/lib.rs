mod alerts;
mod auto_lock;
mod background;
mod backups;
mod command_thread;
mod commands;
mod comparison_commands;
mod config;
#[cfg(debug_assertions)]
mod debug_commands;
mod device_settings;
mod error_detail;
mod folder_imports;
mod holding_import;
mod icon_keys;
mod launch_commands;
mod legacy_migration;
mod live_prices;
mod maintenance;
mod mobile;
mod mobile_commands;
mod open_timing;
mod perf_log;
#[cfg(mobile)]
mod phone_commands;
mod profiles;
mod protection;
mod protection_commands;
mod request_session;
#[cfg(debug_assertions)]
mod retirement_stage_trace;
mod runtime;
mod startup;
mod statement_review;
#[cfg(any(mobile, test))]
mod sync_actions;
mod system_session;
pub mod updater;
mod window_state;

use commands::AppStateHandle;
use std::sync::Mutex;
use tauri::Manager;

// Use Tauri's generated entry point on Android. iOS keeps the same panic boundary below,
// without the stdout-to-os_log redirector that can deadlock with Xcode's log redirection.
// Upstream: https://github.com/tauri-apps/tauri/issues/16482
#[cfg(target_os = "ios")]
#[unsafe(no_mangle)]
#[inline(never)]
pub extern "C" fn start_app() {
    if let Err(error) = std::panic::catch_unwind(std::panic::AssertUnwindSafe(run)) {
        eprintln!("attempt to unwind out of Rust: {error:?}");
        std::process::abort();
    }
}

/// iOS insets the web view's scrolling area for the clock and home indicator, which lays the page out
/// short (a blank band at the bottom) and lets the whole app pan under the clock. The page already keeps
/// clear of both with `env(safe-area-inset-*)`.
#[cfg(target_os = "ios")]
fn draw_edge_to_edge(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    use objc2::{msg_send, runtime::AnyObject};
    const NEVER: isize = 2; // UIScrollViewContentInsetAdjustmentNever
    window.with_webview(|webview| unsafe {
        let view: *mut AnyObject = webview.inner().cast();
        let scroll: *mut AnyObject = msg_send![view, scrollView];
        let _: () = msg_send![scroll, setContentInsetAdjustmentBehavior: NEVER];
    })
}

#[cfg_attr(target_os = "android", tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(command_thread::CommandQueue::start())
        .manage(holding_import::Sessions::default())
        .manage(statement_review::Sessions::default())
        .manage(folder_imports::Discovery::default())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .on_window_event(background::handle_window_event)
        .setup(|app| {
            #[cfg(mobile)]
            app.handle().plugin(tauri_plugin_biometric::init())?;
            #[cfg(mobile)]
            app.handle().plugin(tauri_plugin_barcode_scanner::init())?;
            #[cfg(target_os = "ios")]
            if let Some(window) = app.get_webview_window("main") {
                draw_edge_to_edge(&window)?;
            }
            // This app's earlier names were Meadow, Pennywise and Penny Worth;
            // its current name is Vault Spend. Each rename changed the
            // identifier (tauri.conf.json) and the default database filename
            // ("com.joeyf.<name>" / "<name>.db"), and the AppData folder is
            // keyed by that identifier. The old names are still spelled out
            // in legacy_migration.rs on purpose: that is how an install made
            // under an earlier name finds its data and carries it forward
            // into the Vault Spend folder on first launch.
            //
            // VAULTSPEND_DB_DIR lets E2E tests (see e2e/) point the app at a
            // throwaway directory instead of the real AppData folder, so
            // automated UI testing never touches the user's real data —
            // this substitutes for the *whole* notion of "default
            // location" (including where config.json lives), not just the
            // final db_path, so a test that relocates/restores never
            // touches the real AppData folder's config.json either. Unset
            // in every normal launch, so real usage is unaffected.
            //
            // The default directory is where config.json lives (the one
            // fixed, discoverable location) even after the user relocates
            // their actual database elsewhere via the Reports tab's
            // Settings section — see startup::open_from_disk.
            //
            // **Debug builds default to a dev-only directory, never the
            // real AppData folder, even without VAULTSPEND_DB_DIR set** —
            // a real incident: `npm run tauri dev` (no env var, ordinary
            // local dev workflow) opened a real relocated production
            // database, because config.json is a single machine-wide file
            // keyed only by app identifier, shared by *any* build unless
            // something overrides it. `cfg!(debug_assertions)` is true for
            // every debug/dev build (including `tauri dev` and `tauri
            // build --debug`) and false for a real release build, so this
            // only changes untested local development, never what ships
            // to an actual user — release builds still resolve to the
            // real AppData folder exactly as before. Explicitly setting
            // VAULTSPEND_DB_DIR (E2E tests do) still wins over this.
            let is_real_installation = std::env::var_os("VAULTSPEND_DB_DIR").is_none() && !cfg!(debug_assertions);
            let default_dir = match std::env::var_os("VAULTSPEND_DB_DIR") {
                Some(dir) => std::path::PathBuf::from(dir),
                // A phone's temporary folder can be emptied by the system, so debug builds there use app data.
                None if cfg!(debug_assertions) && cfg!(desktop) => std::env::temp_dir().join("vaultspend-dev-data"),
                None => app.path().app_data_dir()?,
            };
            std::fs::create_dir_all(&default_dir)?;
            open_timing::init(&default_dir);
            // Global, nonfinancial update cache remains independent of profile lock/switch.
            app.manage(updater::service::UpdateService::new(&default_dir.join("updates")));
            // Only against a real install's real AppData folder — never a
            // throwaway test/dev directory, which wouldn't have a genuine
            // sibling legacy-identifier folder to find anyway. A failure
            // here must never block launching the app (same "never let
            // this stop the user" treatment as the automatic backup just
            // below): worst case, nothing gets migrated and the app starts
            // exactly as it would have before this existed.
            if is_real_installation {
                if let Err(e) = legacy_migration::migrate_if_needed(&default_dir, config::DB_FILENAME) {
                    eprintln!("legacy install migration failed (continuing anyway): {e}");
                }
            }
            let config_path = default_dir.join("config.json");

            // This computer's settings (tray, start at sign-in, second backup folders) live in a file
            // beside config.json, so a start with no profile open can still decide what the tray and
            // the window do without a database.
            app.manage(device_settings::DeviceSettingsStore::load(default_dir.join(device_settings::DEVICE_SETTINGS_FILENAME)));
            let mobile_access = mobile::api::MobileAccess::new(default_dir.clone());
            let mobile = mobile::server::MobileService::new(default_dir.clone(), mobile_access.devices.clone());
            app.manage(mobile_access);
            #[cfg(mobile)]
            app.manage(phone_commands::phone(&default_dir));
            #[cfg(mobile)]
            app.manage(phone_commands::Syncing::default());
            app.manage::<AppStateHandle>(runtime::AppRuntime::no_profile_open());
            app.manage(config::AppPaths {
                config_path: config_path.clone(),
                db_path: Mutex::new(default_dir.join(config::DB_FILENAME)),
                generation: std::sync::atomic::AtomicU64::new(0),
            });
            app.manage(startup::LaunchStatus::new(default_dir.clone()));
            // Before anything opens the copy from the computer.
            #[cfg(mobile)]
            for repair in [
                mobile::install::follow_data_folder,
                mobile::install::recover,
                mobile::install::keep_copy_private,
            ] {
                if let Err(error) = repair(&config_path) {
                    eprintln!("{error}");
                }
            }
            app.manage(protection::session::Sessions::new());
            app.manage(auto_lock::AutoLockController::new());
            mobile.attach(app.handle().clone());
            app.manage(mobile.clone());
            mobile.resume();

            if let Err(error) = system_session::install(app.handle()) {
                eprintln!("system session event hook could not be installed: {error}");
            }

            // Restores the window to whatever size (never position — a
            // saved position could sit on a monitor that's no longer
            // connected, leaving the window unreachable) it was last
            // closed at, instead of always reopening at the 800x600
            // default. Written into `default_dir`, the same directory as
            // config.json/the database, so it automatically gets the same
            // debug/E2E isolation the VAULTSPEND_DB_DIR handling above
            // already established — a plugin resolving its own path via
            // `app.path().app_data_dir()` would bypass that and reintroduce
            // the exact real-AppData leak that handling was written to fix.
            window_state::restore_and_track(app.handle(), &default_dir);

            // A profile that can't be opened never aborts the launch: the window shows why, and what the
            // person can do about it (launch_commands.rs). Nothing quietly opens a different file instead.
            // Resolved before anything else opens: an interrupted `enable_protection` (Phase C,
            // Task 5) must either finish or fully unwind before `config.json`'s current db_path is
            // trusted — see `protection::transition::recover_interrupted_operation`'s own doc
            // comment. A journal that cannot even be read is left for the person to see rather than
            // guessed at, the same "never silently open something else" treatment as a damaged
            // profiles.json.
            let handle = app.handle().clone();
            let protection_recovery = protection::transition::recover_interrupted_operation(&config_path)
                .and_then(|()| protection::lifecycle::recover_interrupted_rotation(&config_path))
                .and_then(|()| protection::lifecycle::recover_interrupted_removal(&config_path));
            if let Err(reason) = protection_recovery {
                eprintln!("couldn't recover an interrupted password-protection change: {reason}");
                app.state::<startup::LaunchStatus>().set_error(startup::LaunchError {
                    kind: startup::LaunchErrorKind::ProtectionJournalUnreadable,
                    message: "Vault Spend found an unfinished password-protection change it couldn't safely resolve. Your data files have not been changed.".to_string(),
                    details: reason,
                    db_path: None,
                    can_restore_registry: false,
                    other_profiles: Vec::new(),
                });
                background::sync_tray_with_settings(&handle);
            } else if !(profiles::registry_file_exists(&config_path) && profiles::registered_profiles_strict(&config_path).is_ok()) {
                // No registry at all, OR one that exists but can't even be read: unchanged
                // pre-Phase-C behavior either way — open whatever config.json (or the default
                // location) names directly. `open_from_disk` below already surfaces a damaged
                // registry as its own `RegistryUnreadable` launch error (it calls
                // `registered_profiles_strict` itself), exactly as it always has; that path must
                // keep running for a DAMAGED registry, only a genuinely READABLE one (found by
                // checking here, a real bug caught by Task 9's own e2e suite: checking existence
                // alone also skipped this for a damaged profiles.json, silently losing that error)
                // should skip straight to the selector logic below instead. Once a registry is
                // readable, ANY of its entries could be password protected, which can never be
                // auto-opened without asking first — so nothing here is opened at all; the
                // frontend's very first `get_startup_state` call (now registry-aware, see
                // `launch_commands::current`) shows the selector, a locked profile, or the
                // empty-registry escape instead, and opening only happens once the person actually
                // picks one.
                match startup::open_from_disk(&config_path, &default_dir) {
                    Ok(opened) => startup::activate(&handle, opened),
                    Err(error) => {
                        eprintln!("no profile could be opened at launch: {}", error.message);
                        app.state::<startup::LaunchStatus>().set_error(error);
                        background::sync_tray_with_settings(&handle);
                    }
                }
            } else {
                // A real registry exists and nothing was opened above — still bring the tray up
                // from this computer's settings, the same as every other no-profile-open branch,
                // so it's available while the selector/lock screen is showing.
                background::sync_tray_with_settings(&handle);
            }
            background::start_reminder_thread(handle.clone());
            auto_lock::start_timer_thread(handle.clone());
            folder_imports::start_thread(handle.clone());
            background::hide_if_started_minimized(&handle);

            Ok(())
        })
        .invoke_handler(command_thread::off_main_thread(perf_log::timed(tauri::generate_handler![
            launch_commands::get_startup_state,
            launch_commands::retry_startup,
            launch_commands::restore_registry_backup,
            launch_commands::open_profile_at_launch,
            launch_commands::locate_data_file,
            launch_commands::quit_app,
            launch_commands::start_with_new_data_file,
            launch_commands::start_with_new_profile_list,
            commands::write_text_file,
            commands::save_report_pdf,
            commands::fetch_latest_release,
            updater::service::prepare_signed_update,
            updater::service::download_signed_update,
            updater::service::cancel_signed_update,
            updater::service::install_signed_update,
            commands::get_data_file_location,
            commands::relocate_data_file,
            commands::export_database,
            commands::list_backups,
            commands::create_backup_now,
            commands::get_backup_copy_dir,
            commands::get_background_settings,
            commands::set_tray_enabled,
            commands::set_autostart_enabled,
            commands::send_test_reminder,
            commands::get_alert_settings,
            commands::set_alert_settings,
            commands::check_alerts,
            commands::get_legal_notice_acknowledgement,
            commands::acknowledge_legal_notice,
            commands::set_backup_copy_dir,
            commands::restore_backup,
            commands::list_profiles,
            commands::create_profile,
            commands::add_existing_profile,
            commands::path_looks_password_protected,
            commands::switch_profile,
            commands::rename_profile,
            commands::set_profile_icon,
            commands::delete_profile,
            commands::get_profile_ui_state,
            commands::set_profile_ui_state,
            commands::mark_ui_state_migrated,
            commands::is_ui_state_migrated,
            commands::get_current_generation,
            comparison_commands::get_comparison_setup,
            comparison_commands::save_comparison_setup,
            comparison_commands::get_financial_comparisons,
            protection_commands::show_profile_selector,
            protection_commands::select_profile,
            protection_commands::unlock_profile,
            protection_commands::password_nudge,
            protection_commands::lock_current_profile,
            protection_commands::log_out,
            protection_commands::get_auto_lock_settings,
            protection_commands::set_auto_lock_settings,
            auto_lock::record_trusted_activity,
            auto_lock::note_native_dialog_state,
            protection_commands::verify_current_password,
            protection_commands::change_password,
            protection_commands::begin_regenerate_recovery,
            protection_commands::commit_regenerate_recovery,
            protection_commands::remove_protection,
            protection_commands::verify_recovery_code,
            protection_commands::begin_recovery,
            protection_commands::commit_recovery,
            protection_commands::begin_protection_setup,
            protection_commands::cancel_protection_setup,
            protection_commands::commit_protection_setup,
            protection_commands::list_protection_leftovers,
            protection_commands::delete_protection_leftovers,
            commands::preview_setup_import,
            commands::commit_setup_import,
            commands::count_import_signs,
            commands::inspect_import_columns,
            commands::flip_transaction_signs,
            commands::preview_transaction_account_move,
            commands::move_transactions_to_account,
            commands::get_transaction_account_move,
            commands::list_transaction_account_moves,
            commands::preview_import,
            commands::suggest_import_matches,
            commands::commit_import,
            commands::get_folder_imports,
            commands::set_folder_imports_enabled,
            commands::set_folder_import_folder,
            commands::save_folder_import_mapping,
            commands::delete_folder_import_mapping,
            commands::clear_folder_import_watermark,
            commands::mark_folder_activity_seen,
            commands::test_folder_import_names,
            commands::scan_folder_imports_now,
            commands::list_folder_import_activity,
            commands::inspect_folder_import_columns,
            commands::preview_folder_import,
            commands::commit_folder_import,
            commands::dismiss_folder_import,
            commands::review_folder_import_again,
            commands::create_manual_transaction,
            commands::payee_suggestions,
            commands::get_transaction_context,
            commands::get_transaction_snapshot,
            commands::get_transaction_snapshot_compact,
            commands::get_budget_snapshot,
            commands::get_dashboard_snapshot,
            commands::get_report_summary_snapshot,
            commands::get_report_range_snapshot,
            commands::get_ask_vault_snapshot,
            commands::get_ask_vault_baselines,
            commands::get_ask_vault_retirement_accounts,
            commands::get_ask_vault_retirement_context,
            commands::list_transactions,
            commands::list_transactions_by_ids,
            commands::correct_category,
            commands::bulk_correct_category,
            commands::list_transfer_candidates,
            commands::list_all_transfer_candidate_pairs,
            commands::dismiss_transfer_candidates,
            commands::restore_transfer_candidates,
            commands::link_transfer,
            commands::unlink_transfer,
            commands::list_auto_linked_transfers,
            commands::mark_auto_links_reviewed,
            commands::set_auto_link_transfers,
            commands::list_rules,
            commands::preview_rule,
            commands::save_rule,
            commands::delete_rule,
            commands::bulk_delete_transactions,
            commands::bulk_create_recurring_from_transactions,
            commands::get_stats,
            commands::create_account,
            commands::list_accounts,
            commands::set_account_starting_balance,
            commands::set_account_balance_override,
            commands::set_account_interest_rate,
            commands::set_account_excluded_from_debt_payoff,
            commands::update_account_type,
            commands::delete_account,
            commands::set_account_details,
            commands::set_account_member,
            commands::set_account_icon,
            commands::set_account_hidden,
            commands::create_family_member,
            commands::list_family_members,
            commands::rename_family_member,
            commands::delete_family_member,
            commands::recategorize_uncategorized,
            commands::list_categories,
            commands::list_categories_with_icons,
            commands::create_category,
            commands::set_category_icon,
            commands::rename_category,
            commands::delete_category,
            commands::update_transaction_amount,
            commands::update_transaction_principal_amount,
            commands::update_transaction_account,
            commands::update_transaction_date,
            commands::update_transaction_description,
            commands::update_transaction_notes,
            commands::delete_transaction,
            commands::restore_transactions,
            commands::add_receipt,
            commands::list_receipts,
            commands::transaction_ids_with_receipts,
            commands::receipt_preview,
            commands::save_receipt_copy,
            commands::remove_receipt,
            commands::apply_debt_payment,
            commands::unapply_debt_payment,
            commands::get_transaction_splits,
            commands::set_transaction_splits,
            commands::add_tag,
            commands::remove_tag,
            commands::list_all_tags,
            commands::set_transaction_member,
            commands::bulk_set_transaction_member,
            commands::set_transactions_excluded_from_budget,
            commands::create_bucket,
            commands::list_buckets,
            commands::update_bucket_details,
            commands::rename_bucket,
            commands::set_bucket_member,
            commands::set_bucket_tracks_account,
            commands::add_bucket_contribution,
            commands::delete_bucket,
            commands::set_budget,
            commands::set_budget_cap,
            commands::set_budget_rollover,
            commands::delete_budget,
            commands::get_report,
            commands::budget_actuals_for_month,
            commands::monthly_budget_actuals_by_member,
            commands::budget_actuals_trend,
            commands::suggest_budgets,
            commands::month_review,
            commands::set_month_reviewed,
            commands::list_reviewed_months,
            commands::transactions_for_category,
            commands::spending_transactions_for_category,
            commands::budget_alerts_for_month,
            commands::dashboard_insights,
            commands::debt_payoff_projection,
            commands::list_anomaly_flags,
            commands::dismiss_anomaly_flag,
            commands::create_recurring,
            commands::update_recurring,
            commands::set_recurring_member,
            commands::set_recurring_status,
            commands::set_recurring_details,
            commands::recurring_totals,
            commands::recurring_matches,
            commands::list_recurring,
            commands::delete_recurring,
            commands::list_recurring_candidates,
            commands::dismiss_recurring_candidate,
            commands::dismiss_recurring_price_change,
            commands::create_holding,
            commands::load_holding_import,
            commands::preview_holding_import,
            commands::commit_holding_import,
            commands::cancel_holding_import,
            commands::list_holding_import_files,
            commands::list_holdings,
            commands::update_holding_price,
            commands::portfolio_history,
            commands::account_balance_history,
            commands::category_spending_by_month,
            commands::daily_spending,
            commands::list_account_transactions,
            commands::reconcile_candidates,
            commands::set_transactions_cleared,
            commands::reconcile_status,
            commands::finish_reconciliation,
            commands::last_reconciliation,
            commands::read_statement,
            commands::review_statement,
            commands::statement_lines,
            commands::teach_statement_layout,
            commands::finish_statement_reconciliation,
            commands::cancel_statement_review,
            commands::list_statement_layouts,
            commands::rename_statement_layout,
            commands::delete_statement_layout,
            commands::investment_accumulation,
            commands::list_investment_accumulation,
            commands::account_value_history,
            commands::set_investment_plan,
            commands::get_inflation_pct,
            commands::list_allocation_targets,
            commands::set_allocation_target,
            commands::delete_holding,
            commands::get_live_price_settings,
            commands::set_live_price_settings,
            commands::get_app_settings,
            commands::set_apply_to_debt_enabled,
            commands::set_split_purchases_enabled,
            commands::set_envelope_caps_enabled,
            commands::set_budget_exclusion_enabled,
            commands::set_rollover_enabled,
            commands::set_safe_to_spend_enabled,
            commands::fetch_live_quote,
            commands::refresh_live_prices,
            commands::create_asset,
            commands::list_assets,
            commands::update_asset_value,
            commands::set_asset_member,
            commands::delete_asset,
            commands::get_cash_flow,
            commands::cash_flow_for_range,
            commands::category_spending_for_month,
            commands::month_expense_detail,
            commands::year_over_year_cash_flow,
            commands::cash_flow_forecast,
            commands::bill_aware_forecast,
            commands::average_monthly_spend,
            commands::net_worth_history,
            commands::account_contribution_deltas,
            commands::spending_this_month,
            commands::take_maintenance_summary,
            commands::check_sinking_fund_contributions,
            #[cfg(debug_assertions)]
            debug_commands::debug_process_id,
            #[cfg(debug_assertions)]
            debug_commands::debug_retirement_fixture_allowed,
            #[cfg(debug_assertions)]
            retirement_stage_trace::debug_retirement_stage_begin,
            #[cfg(debug_assertions)]
            retirement_stage_trace::debug_retirement_stage_drain,
            #[cfg(debug_assertions)]
            debug_commands::debug_recovery_code_unlocks,
            #[cfg(debug_assertions)]
            debug_commands::debug_advance_auto_lock,
            #[cfg(debug_assertions)]
            debug_commands::debug_apply_window_lock_trigger,
            #[cfg(debug_assertions)]
            debug_commands::debug_apply_system_session_event,
            #[cfg(debug_assertions)]
            debug_commands::debug_set_main_window_visible,
            #[cfg(debug_assertions)]
            debug_commands::debug_check_reminders,
            #[cfg(debug_assertions)]
            debug_commands::debug_check_alerts,
            #[cfg(debug_assertions)]
            debug_commands::debug_start_mobile_asset_server,
            #[cfg(debug_assertions)]
            debug_commands::debug_start_mobile_setup_server,
            #[cfg(debug_assertions)]
            debug_commands::debug_quit_app,
            #[cfg(debug_assertions)]
            debug_commands::debug_mobile_authorization_race,
            #[cfg(debug_assertions)]
            debug_commands::debug_mobile_database_digest,
            #[cfg(debug_assertions)]
            debug_commands::debug_enable_protection_short_password,
            #[cfg(debug_assertions)]
            debug_commands::debug_seed_outdated_mobile_identity,
            mobile_commands::mobile_server_status,
            mobile_commands::mobile_begin_pairing,
            mobile_commands::mobile_begin_app_pairing,
            #[cfg(mobile)]
            phone_commands::phone_pair_begin,
            #[cfg(mobile)]
            phone_commands::phone_pair_check,
            #[cfg(mobile)]
            phone_commands::phone_paired,
            #[cfg(mobile)]
            phone_commands::phone_forget,
            #[cfg(mobile)]
            phone_commands::phone_sync,
            #[cfg(mobile)]
            phone_commands::phone_apply,
            #[cfg(mobile)]
            phone_commands::phone_discard_changes,
            #[cfg(mobile)]
            phone_commands::phone_copy_date,
            #[cfg(mobile)]
            phone_commands::phone_records_changes,
            #[cfg(mobile)]
            phone_commands::phone_allow_notifications,
            #[cfg(mobile)]
            phone_commands::phone_refresh_reminders,
            mobile_commands::mobile_pending_pairings,
            mobile_commands::mobile_pairing_profiles,
            mobile_commands::mobile_decide_pairing,
            mobile_commands::mobile_cancel_pairing,
            mobile_commands::mobile_list_devices,
            mobile_commands::mobile_revoke_device,
            mobile_commands::mobile_remove_grant,
            mobile_commands::mobile_set_write_access,
            mobile_commands::mobile_network_interfaces,
            mobile_commands::mobile_configure,
            mobile_commands::mobile_configure_guided,
            mobile_commands::mobile_begin_setup,
            mobile_commands::mobile_cancel_setup,
            mobile_commands::mobile_setup_status,
            mobile_commands::mobile_disable,
            mobile_commands::mobile_public_certificate,
            mobile_commands::mobile_saved_config,
            mobile_commands::mobile_reset_trust,
            mobile_commands::mobile_export_certificate,
        ])))
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit) {
                app.state::<mobile::server::MobileService>().stop();
            }
        });
}

#[cfg(test)]
mod release_registration_tests {
    /// `debug_commands` only exists in debug builds, so every reference to it in the command handler
    /// list must sit directly under a `#[cfg(debug_assertions)]` attribute. A missing one compiles in
    /// every debug build (and passes every debug-driven test) but stops a release build from
    /// compiling at all, so this keeps that class of mistake from reaching an installer.
    #[test]
    fn every_debug_command_registration_is_compiled_out_of_release_builds() {
        let source = include_str!("lib.rs");
        let lines: Vec<&str> = source.lines().map(str::trim).collect();
        let registrations: Vec<usize> = (0..lines.len()).filter(|&i| lines[i].starts_with("debug_commands::")).collect();
        assert!(
            registrations.len() >= 7,
            "expected to find the debug command registrations, found {}",
            registrations.len()
        );
        let ungated: Vec<&str> = registrations
            .into_iter()
            .filter(|&i| i == 0 || lines[i - 1] != "#[cfg(debug_assertions)]")
            .map(|i| lines[i])
            .collect();
        assert!(ungated.is_empty(), "these would stop a release build from compiling: {ungated:?}");
    }
}
