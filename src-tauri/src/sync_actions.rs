//! What every command the page can call does for a phone that sends its changes back to a computer.
//! A command that isn't listed here is refused on such a phone, and a test fails until it is listed.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Class {
    /// Changes none of the person's data.
    Read,
    /// Recorded on the phone and applied on the computer at sync.
    Synced,
    /// Belongs to the device it runs on and is never sent.
    DeviceOnly,
    /// Housekeeping each device works out for its own screens; the computer's results win.
    Upkeep,
    /// Refused on the phone.
    ComputerOnly,
}

/// In the order of the handler list in `lib.rs`.
pub const COMMANDS: &[(&str, Class)] = &[
    ("get_startup_state", Class::Read),
    ("retry_startup", Class::DeviceOnly),
    ("restore_registry_backup", Class::ComputerOnly),
    ("open_profile_at_launch", Class::DeviceOnly),
    ("locate_data_file", Class::ComputerOnly),
    ("quit_app", Class::DeviceOnly),
    ("start_with_new_data_file", Class::ComputerOnly),
    ("start_with_new_profile_list", Class::ComputerOnly),
    ("write_text_file", Class::DeviceOnly),
    ("save_report_pdf", Class::DeviceOnly),
    ("fetch_latest_release", Class::Read),
    ("get_data_file_location", Class::Read),
    ("relocate_data_file", Class::ComputerOnly),
    ("export_database", Class::ComputerOnly),
    ("list_backups", Class::Read),
    ("create_backup_now", Class::ComputerOnly),
    ("get_backup_copy_dir", Class::Read),
    ("get_background_settings", Class::Read),
    ("set_tray_enabled", Class::DeviceOnly),
    ("set_autostart_enabled", Class::ComputerOnly),
    ("send_test_reminder", Class::DeviceOnly),
    ("get_alert_settings", Class::Read),
    ("set_alert_settings", Class::DeviceOnly),
    ("check_alerts", Class::DeviceOnly),
    ("get_legal_notice_acknowledgement", Class::Read),
    ("acknowledge_legal_notice", Class::DeviceOnly),
    ("set_backup_copy_dir", Class::ComputerOnly),
    ("restore_backup", Class::ComputerOnly),
    ("list_profiles", Class::Read),
    ("create_profile", Class::DeviceOnly),
    ("add_existing_profile", Class::DeviceOnly),
    ("path_looks_password_protected", Class::Read),
    ("switch_profile", Class::DeviceOnly),
    ("rename_profile", Class::DeviceOnly),
    ("set_profile_icon", Class::DeviceOnly),
    ("delete_profile", Class::DeviceOnly),
    ("get_profile_ui_state", Class::Read),
    ("set_profile_ui_state", Class::DeviceOnly),
    ("mark_ui_state_migrated", Class::DeviceOnly),
    ("is_ui_state_migrated", Class::Read),
    ("get_current_generation", Class::Read),
    ("get_comparison_setup", Class::Read),
    ("save_comparison_setup", Class::Synced),
    ("get_financial_comparisons", Class::Read),
    ("show_profile_selector", Class::DeviceOnly),
    ("select_profile", Class::DeviceOnly),
    ("unlock_profile", Class::DeviceOnly),
    ("password_nudge", Class::Read),
    ("lock_current_profile", Class::DeviceOnly),
    ("log_out", Class::DeviceOnly),
    ("get_auto_lock_settings", Class::Read),
    ("set_auto_lock_settings", Class::DeviceOnly),
    ("record_trusted_activity", Class::DeviceOnly),
    ("note_native_dialog_state", Class::DeviceOnly),
    ("verify_current_password", Class::Read),
    ("change_password", Class::ComputerOnly),
    ("begin_regenerate_recovery", Class::ComputerOnly),
    ("commit_regenerate_recovery", Class::ComputerOnly),
    ("remove_protection", Class::ComputerOnly),
    ("verify_recovery_code", Class::Read),
    ("begin_recovery", Class::ComputerOnly),
    ("commit_recovery", Class::ComputerOnly),
    ("begin_protection_setup", Class::ComputerOnly),
    ("cancel_protection_setup", Class::ComputerOnly),
    ("commit_protection_setup", Class::ComputerOnly),
    ("list_protection_leftovers", Class::Read),
    ("delete_protection_leftovers", Class::ComputerOnly),
    ("preview_setup_import", Class::Read),
    ("commit_setup_import", Class::Synced),
    ("count_import_signs", Class::Read),
    ("inspect_import_columns", Class::Read),
    ("flip_transaction_signs", Class::Synced),
    ("preview_transaction_account_move", Class::Read),
    ("move_transactions_to_account", Class::Synced),
    ("get_transaction_account_move", Class::Read),
    ("list_transaction_account_moves", Class::Read),
    ("preview_import", Class::Read),
    ("suggest_import_matches", Class::Read),
    ("commit_import", Class::Synced),
    ("get_folder_imports", Class::Read),
    ("set_folder_imports_enabled", Class::ComputerOnly),
    ("set_folder_import_folder", Class::ComputerOnly),
    ("save_folder_import_mapping", Class::ComputerOnly),
    ("delete_folder_import_mapping", Class::ComputerOnly),
    ("clear_folder_import_watermark", Class::ComputerOnly),
    ("mark_folder_activity_seen", Class::ComputerOnly),
    ("test_folder_import_names", Class::Read),
    ("scan_folder_imports_now", Class::ComputerOnly),
    ("list_folder_import_activity", Class::Read),
    ("inspect_folder_import_columns", Class::Read),
    ("preview_folder_import", Class::ComputerOnly),
    ("commit_folder_import", Class::ComputerOnly),
    ("dismiss_folder_import", Class::ComputerOnly),
    ("review_folder_import_again", Class::ComputerOnly),
    ("create_manual_transaction", Class::Synced),
    ("payee_suggestions", Class::Read),
    ("get_transaction_context", Class::Read),
    ("get_transaction_snapshot", Class::Read),
    ("get_transaction_snapshot_compact", Class::Read),
    ("get_budget_snapshot", Class::Read),
    ("get_dashboard_snapshot", Class::Read),
    ("get_report_summary_snapshot", Class::Read),
    ("get_report_range_snapshot", Class::Read),
    ("get_ask_vault_snapshot", Class::Read),
    ("get_ask_vault_baselines", Class::Read),
    ("get_ask_vault_retirement_accounts", Class::Read),
    ("get_ask_vault_retirement_context", Class::Read),
    ("list_transactions", Class::Read),
    ("list_transactions_by_ids", Class::Read),
    ("correct_category", Class::Synced),
    ("bulk_correct_category", Class::Synced),
    ("list_transfer_candidates", Class::Read),
    ("list_all_transfer_candidate_pairs", Class::Read),
    ("dismiss_transfer_candidates", Class::Synced),
    ("restore_transfer_candidates", Class::Synced),
    ("link_transfer", Class::Synced),
    ("unlink_transfer", Class::Synced),
    ("list_auto_linked_transfers", Class::Read),
    ("mark_auto_links_reviewed", Class::Synced),
    ("set_auto_link_transfers", Class::Synced),
    ("list_rules", Class::Read),
    ("preview_rule", Class::Read),
    ("save_rule", Class::Synced),
    ("delete_rule", Class::Synced),
    ("bulk_delete_transactions", Class::Synced),
    ("bulk_create_recurring_from_transactions", Class::Synced),
    ("get_stats", Class::Read),
    ("create_account", Class::Synced),
    ("list_accounts", Class::Read),
    ("set_account_starting_balance", Class::Synced),
    ("set_account_balance_override", Class::Synced),
    ("set_account_interest_rate", Class::Synced),
    ("set_account_excluded_from_debt_payoff", Class::Synced),
    ("update_account_type", Class::Synced),
    ("delete_account", Class::Synced),
    ("set_account_details", Class::Synced),
    ("set_account_member", Class::Synced),
    ("set_account_icon", Class::Synced),
    ("set_account_hidden", Class::Synced),
    ("create_family_member", Class::Synced),
    ("list_family_members", Class::Read),
    ("rename_family_member", Class::Synced),
    ("delete_family_member", Class::Synced),
    ("recategorize_uncategorized", Class::Synced),
    ("list_categories", Class::Read),
    ("list_categories_with_icons", Class::Read),
    ("create_category", Class::Synced),
    ("set_category_icon", Class::Synced),
    ("rename_category", Class::Synced),
    ("delete_category", Class::Synced),
    ("update_transaction_amount", Class::Synced),
    ("update_transaction_principal_amount", Class::Synced),
    ("update_transaction_account", Class::Synced),
    ("update_transaction_date", Class::Synced),
    ("update_transaction_description", Class::Synced),
    ("update_transaction_notes", Class::Synced),
    ("delete_transaction", Class::Synced),
    ("restore_transactions", Class::Synced),
    ("add_receipt", Class::ComputerOnly),
    ("list_receipts", Class::Read),
    ("transaction_ids_with_receipts", Class::Read),
    ("receipt_preview", Class::ComputerOnly),
    ("save_receipt_copy", Class::ComputerOnly),
    ("remove_receipt", Class::ComputerOnly),
    ("apply_debt_payment", Class::Synced),
    ("unapply_debt_payment", Class::Synced),
    ("get_transaction_splits", Class::Read),
    ("set_transaction_splits", Class::Synced),
    ("add_tag", Class::Synced),
    ("remove_tag", Class::Synced),
    ("list_all_tags", Class::Read),
    ("set_transaction_member", Class::Synced),
    ("bulk_set_transaction_member", Class::Synced),
    ("set_transactions_excluded_from_budget", Class::Synced),
    ("create_bucket", Class::Synced),
    ("list_buckets", Class::Read),
    ("update_bucket_details", Class::Synced),
    ("rename_bucket", Class::Synced),
    ("set_bucket_member", Class::Synced),
    ("set_bucket_tracks_account", Class::Synced),
    ("add_bucket_contribution", Class::Synced),
    ("delete_bucket", Class::Synced),
    ("set_budget", Class::Synced),
    ("set_budget_cap", Class::Synced),
    ("set_budget_rollover", Class::Synced),
    ("delete_budget", Class::Synced),
    ("get_report", Class::Read),
    ("budget_actuals_for_month", Class::Read),
    ("monthly_budget_actuals_by_member", Class::Read),
    ("budget_actuals_trend", Class::Read),
    ("suggest_budgets", Class::Read),
    ("month_review", Class::Read),
    ("set_month_reviewed", Class::Synced),
    ("list_reviewed_months", Class::Read),
    ("transactions_for_category", Class::Read),
    ("spending_transactions_for_category", Class::Read),
    ("budget_alerts_for_month", Class::Read),
    ("dashboard_insights", Class::Read),
    ("debt_payoff_projection", Class::Read),
    ("list_anomaly_flags", Class::Read),
    ("dismiss_anomaly_flag", Class::Synced),
    ("create_recurring", Class::Synced),
    ("update_recurring", Class::Synced),
    ("set_recurring_member", Class::Synced),
    ("set_recurring_status", Class::Synced),
    ("set_recurring_details", Class::Synced),
    ("recurring_totals", Class::Read),
    ("recurring_matches", Class::Read),
    ("list_recurring", Class::Read),
    ("delete_recurring", Class::Synced),
    ("list_recurring_candidates", Class::Read),
    ("dismiss_recurring_candidate", Class::Synced),
    ("dismiss_recurring_price_change", Class::Synced),
    ("create_holding", Class::Synced),
    ("load_holding_import", Class::DeviceOnly),
    ("preview_holding_import", Class::Read),
    ("commit_holding_import", Class::Synced),
    ("cancel_holding_import", Class::DeviceOnly),
    ("list_holding_import_files", Class::Read),
    ("list_holdings", Class::Read),
    ("update_holding_price", Class::Synced),
    ("portfolio_history", Class::Read),
    ("account_balance_history", Class::Read),
    ("category_spending_by_month", Class::Read),
    ("daily_spending", Class::Read),
    ("list_account_transactions", Class::Read),
    ("reconcile_candidates", Class::Read),
    ("set_transactions_cleared", Class::ComputerOnly),
    ("reconcile_status", Class::Read),
    ("finish_reconciliation", Class::ComputerOnly),
    ("last_reconciliation", Class::Read),
    ("read_statement", Class::Read),
    ("review_statement", Class::Read),
    ("statement_lines", Class::Read),
    ("teach_statement_layout", Class::ComputerOnly),
    ("finish_statement_reconciliation", Class::ComputerOnly),
    ("cancel_statement_review", Class::DeviceOnly),
    ("list_statement_layouts", Class::Read),
    ("rename_statement_layout", Class::ComputerOnly),
    ("delete_statement_layout", Class::ComputerOnly),
    ("investment_accumulation", Class::Read),
    ("list_investment_accumulation", Class::Read),
    ("account_value_history", Class::Read),
    ("set_investment_plan", Class::Synced),
    ("get_inflation_pct", Class::Read),
    ("list_allocation_targets", Class::Read),
    ("set_allocation_target", Class::Synced),
    ("delete_holding", Class::Synced),
    ("get_live_price_settings", Class::Read),
    ("set_live_price_settings", Class::ComputerOnly),
    ("get_app_settings", Class::Read),
    ("set_apply_to_debt_enabled", Class::Synced),
    ("set_split_purchases_enabled", Class::Synced),
    ("set_envelope_caps_enabled", Class::Synced),
    ("set_budget_exclusion_enabled", Class::Synced),
    ("set_rollover_enabled", Class::Synced),
    ("set_safe_to_spend_enabled", Class::Synced),
    ("fetch_live_quote", Class::ComputerOnly),
    ("refresh_live_prices", Class::ComputerOnly),
    ("create_asset", Class::Synced),
    ("list_assets", Class::Read),
    ("update_asset_value", Class::Synced),
    ("set_asset_member", Class::Synced),
    ("delete_asset", Class::Synced),
    ("get_cash_flow", Class::Read),
    ("cash_flow_for_range", Class::Read),
    ("category_spending_for_month", Class::Read),
    ("month_expense_detail", Class::Read),
    ("year_over_year_cash_flow", Class::Read),
    ("cash_flow_forecast", Class::Read),
    ("bill_aware_forecast", Class::Read),
    ("average_monthly_spend", Class::Read),
    ("net_worth_history", Class::Read),
    ("account_contribution_deltas", Class::Read),
    ("spending_this_month", Class::Read),
    ("take_maintenance_summary", Class::DeviceOnly),
    ("check_sinking_fund_contributions", Class::Upkeep),
    ("debug_process_id", Class::DeviceOnly),
    ("debug_retirement_fixture_allowed", Class::DeviceOnly),
    ("debug_retirement_stage_begin", Class::DeviceOnly),
    ("debug_retirement_stage_drain", Class::DeviceOnly),
    ("debug_recovery_code_unlocks", Class::DeviceOnly),
    ("debug_advance_auto_lock", Class::DeviceOnly),
    ("debug_apply_window_lock_trigger", Class::DeviceOnly),
    ("debug_apply_system_session_event", Class::DeviceOnly),
    ("debug_set_main_window_visible", Class::DeviceOnly),
    ("debug_check_reminders", Class::DeviceOnly),
    ("debug_check_alerts", Class::DeviceOnly),
    ("debug_start_mobile_asset_server", Class::DeviceOnly),
    ("debug_start_mobile_setup_server", Class::DeviceOnly),
    ("debug_quit_app", Class::DeviceOnly),
    ("debug_mobile_authorization_race", Class::DeviceOnly),
    ("debug_mobile_database_digest", Class::DeviceOnly),
    ("debug_enable_protection_short_password", Class::DeviceOnly),
    ("debug_seed_outdated_mobile_identity", Class::DeviceOnly),
    ("mobile_server_status", Class::Read),
    ("mobile_begin_pairing", Class::ComputerOnly),
    ("mobile_begin_app_pairing", Class::ComputerOnly),
    ("phone_pair_begin", Class::DeviceOnly),
    ("phone_pair_check", Class::DeviceOnly),
    ("phone_paired", Class::Read),
    ("phone_forget", Class::DeviceOnly),
    ("phone_sync", Class::DeviceOnly),
    ("phone_apply", Class::DeviceOnly),
    ("phone_discard_changes", Class::DeviceOnly),
    ("phone_copy_date", Class::Read),
    ("phone_records_changes", Class::Read),
    ("phone_allow_notifications", Class::DeviceOnly),
    ("phone_refresh_reminders", Class::DeviceOnly),
    ("mobile_pending_pairings", Class::Read),
    ("mobile_pairing_profiles", Class::Read),
    ("mobile_decide_pairing", Class::ComputerOnly),
    ("mobile_cancel_pairing", Class::ComputerOnly),
    ("mobile_list_devices", Class::Read),
    ("mobile_revoke_device", Class::ComputerOnly),
    ("mobile_remove_grant", Class::ComputerOnly),
    ("mobile_set_write_access", Class::ComputerOnly),
    ("mobile_network_interfaces", Class::Read),
    ("mobile_configure", Class::ComputerOnly),
    ("mobile_configure_guided", Class::ComputerOnly),
    ("mobile_begin_setup", Class::ComputerOnly),
    ("mobile_cancel_setup", Class::ComputerOnly),
    ("mobile_setup_status", Class::Read),
    ("mobile_disable", Class::ComputerOnly),
    ("mobile_public_certificate", Class::Read),
    ("mobile_saved_config", Class::Read),
    ("mobile_reset_trust", Class::ComputerOnly),
    ("mobile_export_certificate", Class::ComputerOnly),
    ("cancel_signed_update", Class::ComputerOnly),
    ("download_signed_update", Class::ComputerOnly),
    ("install_signed_update", Class::ComputerOnly),
    ("prepare_signed_update", Class::ComputerOnly),
];

pub fn class_of(command: &str) -> Option<Class> {
    COMMANDS.iter().find(|(name, _)| *name == command).map(|(_, class)| *class)
}

/// Why this command can't run on a phone whose copy sends changes, or `None` if it can.
pub fn refusal_on_phone(command: &str) -> Option<&'static str> {
    match class_of(command) {
        Some(Class::Read | Class::Synced | Class::DeviceOnly | Class::Upkeep) => None,
        Some(Class::ComputerOnly) | None => Some("This can only be done on your computer."),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::{BTreeMap, BTreeSet};

    /// The names in the handler list in `lib.rs`.
    fn registered() -> Vec<String> {
        let source = include_str!("lib.rs").replace("\r\n", "\n");
        let list = &source[source.find("generate_handler![").expect("the handler list")..];
        let list = &list[..list.find("])))").expect("the end of the handler list")];
        list.lines()
            .skip(1)
            .map(str::trim)
            .filter(|line| !line.is_empty() && !line.starts_with("#[") && !line.starts_with("//"))
            .map(|line| line.trim_end_matches(',').rsplit("::").next().unwrap().to_string())
            .collect()
    }

    /// Each command in the files that record, with its body.
    fn bodies() -> BTreeMap<String, String> {
        let sources = [
            include_str!("commands/accounts.rs"),
            include_str!("commands/assets.rs"),
            include_str!("commands/budgets.rs"),
            include_str!("commands/categories.rs"),
            include_str!("commands/holding_import.rs"),
            include_str!("commands/import.rs"),
            include_str!("commands/investments.rs"),
            include_str!("commands/recurring.rs"),
            include_str!("commands/statements.rs"),
            include_str!("commands/system.rs"),
            include_str!("commands/transactions.rs"),
            include_str!("comparison_commands.rs"),
        ];
        let mut found = BTreeMap::new();
        for source in sources {
            let source = source.replace("\r\n", "\n");
            for part in source.split("#[tauri::command").skip(1) {
                let Some(at) = part.find("fn ") else { continue };
                let name: String = part[at + 3..].chars().take_while(|c| c.is_alphanumeric() || *c == '_').collect();
                let end = part.find("\n}\n").map_or(part.len(), |end| end + 2);
                found.insert(name, part[..end].to_string());
            }
        }
        found
    }

    #[test]
    fn every_command_is_classified_once_and_nothing_else_is_listed() {
        let registered: BTreeSet<String> = registered().into_iter().collect();
        assert!(registered.len() > 250, "only {} commands found", registered.len());
        let listed: BTreeSet<String> = COMMANDS.iter().map(|(name, _)| name.to_string()).collect();
        assert_eq!(listed.len(), COMMANDS.len(), "a command is listed twice");
        let missing: Vec<_> = registered.difference(&listed).collect();
        assert!(missing.is_empty(), "classify these in sync_actions.rs: {missing:?}");
        let stale: Vec<_> = listed.difference(&registered).collect();
        assert!(stale.is_empty(), "these are no longer commands: {stale:?}");
    }

    #[test]
    fn synced_commands_record_their_change_and_no_others_do() {
        let bodies = bodies();
        // This one records in a helper the command calls, which other code shares.
        let helpers = [("commit_import_for(", include_str!("commands/import.rs"), "phone::import(")];
        let records = |name: &str| {
            bodies.get(name).is_some_and(|body| {
                body.contains("phone::") || helpers.iter().any(|(call, file, record)| body.contains(call) && file.contains(record))
            })
        };
        let silent: Vec<_> = COMMANDS
            .iter()
            .filter(|(name, class)| *class == Class::Synced && !records(name))
            .map(|(name, _)| *name)
            .collect();
        assert!(silent.is_empty(), "classed as synced but they record nothing: {silent:?}");
        let loud: Vec<_> = bodies
            .keys()
            .filter(|name| records(name) && class_of(name) != Some(Class::Synced))
            .collect();
        assert!(loud.is_empty(), "these record but aren't classed as synced: {loud:?}");
    }

    #[test]
    fn what_is_unlisted_or_belongs_to_the_computer_is_refused_on_the_phone() {
        assert!(refusal_on_phone("some_command_added_later").is_some());
        for name in [
            "restore_backup",
            "change_password",
            "refresh_live_prices",
            "rename_statement_layout",
            "finish_reconciliation",
            "finish_statement_reconciliation",
        ] {
            assert!(refusal_on_phone(name).is_some(), "{name}");
        }
        for name in [
            "set_tray_enabled",
            "commit_import",
            "commit_holding_import",
            "commit_setup_import",
            "create_asset",
            "save_rule",
            "phone_sync",
            "list_accounts",
            "set_profile_ui_state",
            "unlock_profile",
        ] {
            assert_eq!(refusal_on_phone(name), None, "{name}");
        }
    }
}
