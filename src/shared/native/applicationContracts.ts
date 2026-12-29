import { array, boolean, date, decimal, id, integer, nullable, object, string, type Check } from "./contractChecks";
import { TransactionError } from "./transactionContracts";
const optional = (check: Check): Check => (value) => value === undefined || check(value);
const asset = object({
  id,
  name: string,
  asset_type: string,
  value: decimal,
  valued_on: date,
  notes: nullable(string),
  member_id: nullable(id),
  member_name: nullable(string),
});
const holding = object({
  id,
  account_id: id,
  account_name: string,
  symbol: string,
  name: string,
  shares: decimal,
  price: decimal,
  cost_basis: decimal,
  asset_class: nullable(string),
  value: decimal,
  gain_loss: decimal,
  prev_close: nullable(decimal),
  day_gain_loss: nullable(decimal),
});
const bucket = object({
  id,
  name: string,
  target_amount: nullable(decimal),
  saved_amount: decimal,
  target_date: nullable(date),
  account_id: nullable(id),
  account_name: nullable(string),
  member_id: nullable(id),
  member_name: nullable(string),
  sinking_amount: nullable(decimal),
  color: nullable(string),
  icon_key: nullable(string),
  tracks_account: boolean,
  monthly_pace: decimal,
});
const recurring = object({
  id,
  merchant: string,
  category: nullable(string),
  amount: decimal,
  cadence: string,
  anchor_date: date,
  next_date: date,
  account_id: nullable(id),
  account_name: nullable(string),
  member_id: nullable(id),
  member_name: nullable(string),
  status: (v) => v === "keep" || v === "reviewing" || v === "cancelling" || v === "canceled",
  trial_ends_on: optional(nullable(date)),
  notice_days: optional(nullable(integer)),
  remind_days: optional(nullable(integer)),
  cancel_url: optional(nullable(string)),
  note: optional(nullable(string)),
  cancel_confirmed_on: optional(nullable(date)),
  decide_by: optional(nullable(date)),
});
const investmentAccumulation = object({
  account_id: id,
  months: array(object({ month: string, money_in: decimal, money_out: decimal })),
  total_in: decimal,
  total_out: decimal,
  net: decimal,
  first_deposit: nullable(date),
  deposit_count: integer,
  plan: object({
    monthly_contribution: nullable(decimal),
    annual_return_pct: decimal,
    withdraw_month: nullable(string),
    withdraw_years: nullable(integer),
  }),
});
export const applicationChecks: Record<string, Check> = {
  list_investment_accumulation: array(investmentAccumulation),
  get_inflation_pct: decimal,
  list_assets: array(asset),
  list_holdings: array(holding),
  list_buckets: array(bucket),
  list_recurring: array(recurring),
  portfolio_history: array(object({ date, value: decimal })),
  list_allocation_targets: array(object({ asset_class: string, percent: decimal })),
  recurring_totals: object({
    monthly_expense: decimal,
    monthly_income: decimal,
    annual_expense: decimal,
    annual_income: decimal,
  }),
  recurring_matches: array(
    object({
      recurring_id: id,
      state: (v) => ["paid", "pending", "missed", "unmatched", "upcoming"].includes(v as string),
      last_due: nullable(date),
      last_paid_date: nullable(date),
      last_paid_amount: nullable(decimal),
      price_change: nullable(object({ from: decimal, to: decimal })),
      charged_after_cancel: optional(boolean),
    }),
  ),
  list_recurring_candidates: array(
    object({
      merchant: string,
      category: nullable(string),
      amount: decimal,
      cadence: string,
      anchor_date: date,
      occurrence_count: integer,
    }),
  ),
  list_profiles: array(
    object({
      id: string,
      name: string,
      is_active: boolean,
      icon_key: nullable(string),
      is_password_protected: boolean,
    }),
  ),
  list_backups: array(object({ filename: string, created_at: string, size_bytes: integer })),
  get_backup_copy_dir: nullable(string),
  get_data_file_location: string,
  get_app_settings: object({
    apply_to_debt_enabled: boolean,
    split_purchases_enabled: boolean,
    envelope_caps_enabled: boolean,
    rollover_enabled: boolean,
    auto_link_transfers: boolean,
    safe_to_spend_enabled: boolean,
    budget_exclusion_enabled: boolean,
  }),
  get_background_settings: object({ tray_enabled: boolean, autostart_enabled: boolean, autostart_supported: boolean }),
  get_live_price_settings: object({
    enabled: boolean,
    provider: (v) => ["alpha_vantage", "finnhub", "twelve_data", "stockdata_org"].includes(v as string),
    last_refreshed_at: nullable(string),
    requests_used_today: integer,
    requests_limit: nullable(integer),
  }),
};
export function validateApplicationResult<T>(command: string, value: unknown): T {
  const check = applicationChecks[command];
  if (check && !check(value))
    throw new TransactionError(
      "invalid_response",
      `The app received incomplete ${command.replace(/_/g, " ")} data. Retry loading it.`,
    );
  return value as T;
}
/** Reads only a Dashboard card shows: the card says so itself when one fails. */
const cardOnlyReads = new Set(["list_investment_accumulation", "get_inflation_pct"]);
/** The failures the page-wide "Related profile data" banner reports. */
export function bannerErrors<T>(errors: Record<string, T>): T[] {
  return Object.entries(errors).filter(([command]) => !cardOnlyReads.has(command)).map(([, error]) => error);
}
/** Explicit mutation domains; backup/UI bookkeeping does not invalidate financial views. */
export const financialMutations = new Set([
  "set_budget",
  "set_budget_cap",
  "set_budget_rollover",
  "delete_budget",
  "set_envelope_caps_enabled",
  "set_budget_exclusion_enabled",
  "set_rollover_enabled",
  "set_safe_to_spend_enabled",
  "create_bucket",
  "update_bucket_details",
  "rename_bucket",
  "set_bucket_member",
  "set_bucket_tracks_account",
  "add_bucket_contribution",
  "delete_bucket",
  "create_recurring",
  "update_recurring",
  "set_recurring_member",
  "set_recurring_status",
  "set_recurring_details",
  "delete_recurring",
  "dismiss_recurring_candidate",
  "dismiss_recurring_price_change",
  "create_holding",
  "update_holding_price",
  "delete_holding",
  "set_allocation_target",
  "refresh_live_prices",
  "set_live_price_settings",
  "create_asset",
  "update_asset_value",
  "set_asset_member",
  "delete_asset",
  "set_account_member",
  "set_account_hidden",
  "create_family_member",
  "rename_family_member",
  "delete_family_member",
  "create_category",
  "rename_category",
  "delete_category",
  "set_category_icon",
  "commit_setup_import",
]);
