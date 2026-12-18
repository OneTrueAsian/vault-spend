import { invokeProfile } from "../native/profileIpc";

export type UiStateKey =
  | "saved_filters"
  | "safe_to_spend_buffer"
  | "notified_bills"
  | "category_order"
  | "show_bill_names_in_reminders"
  | "dashboard_layout"
  | "dashboard_custom_layouts"
  | "quick_settings"
  | "dashboard_card_settings"
  | "report_selections";

/** `set_profile_ui_state`'s staleness guard needs the backend's current generation number — the
 * frontend had no reason to track its own copy of it before this. Fetched once per mount; `App`
 * remounts fresh (a new `key`) whenever the live profile changes, so a stale value here can't
 * outlive the profile it was fetched for. */
export const getCurrentGeneration = () => invokeProfile("get_current_generation");

export const getProfileUiState = (key: UiStateKey) => invokeProfile("get_profile_ui_state", { key });

export const setProfileUiState = (key: UiStateKey, value: string, expectedGeneration: number) =>
  invokeProfile("set_profile_ui_state", { key, value, expectedGeneration });

/** What every save of a loaded value passes on: the profile generation read before the value was, so a write is
 * refused after a profile switch. It rejects when the read threw, so nothing is written over what was not read. */
export function saveOwner(generation: Promise<number>, loaded: Promise<{ readFailed?: boolean }>): Promise<number> {
  const owner = loaded.then(({ readFailed }) => {
    if (readFailed) throw new Error("The saved value could not be read.");
    return generation;
  });
  owner.catch(() => {}); // only a save looks at it, and then writes nothing
  return owner;
}

/** The exact global keys these settings used before this table existed — never read again once
 * `migrateLegacyProfileUiState` has run once on this computer (`device_settings.ui_state_migrated`).
 * `show_bill_names_in_reminders` is not here: it was born in this table, with no earlier
 * localStorage form to migrate from. `dashboard_layout`/`dashboard_custom_layouts` joined later
 * (Phase E Task 8's browser-state audit): an investment widget's id can embed a real account name,
 * so the arrangement is profile financial content, not the per-viewer display choice it was
 * originally treated as — see `dashboardLayout.ts`. */
// The "meadow-" keys keep the app's earliest name (Meadow) on purpose: these are the exact keys older versions wrote, so
// they have to stay as they are for a person's saved settings to be found and carried over.
const LEGACY_KEYS: Partial<Record<UiStateKey, string>> = {
  saved_filters: "meadow-saved-ledger-filters", // App.tsx
  safe_to_spend_buffer: "vaultspend-safe-to-spend-buffer", // SafeToSpendCard.tsx
  notified_bills: "vaultspend-notified-bills", // App.tsx
  category_order: "meadow-budget-category-order", // BudgetView.tsx
  dashboard_layout: "meadow-dashboard-layout", // dashboardLayout.ts
  dashboard_custom_layouts: "meadow-dashboard-custom-layouts", // dashboardLayout.ts
};

/** Moves any legacy browser-storage values into the currently open profile's database, once per
 * computer. Every database write completes (and is awaited) before the migrated marker is set, and
 * the marker is set before any legacy key is removed — a crash between the writes and the marker
 * simply re-runs this on the next launch (an idempotent overwrite of the same values); a crash
 * between the marker and the removal leaves the old browser keys as harmless, never-read-again
 * orphans rather than re-importing anything twice. Safe to call on every launch. */
export async function migrateLegacyProfileUiState(expectedGeneration: number, alreadyMigrated: boolean): Promise<void> {
  if (alreadyMigrated) return;
  const writes: Promise<void>[] = [];
  for (const [key, legacyKey] of Object.entries(LEGACY_KEYS) as [UiStateKey, string][]) {
    const value = localStorage.getItem(legacyKey);
    if (value !== null) writes.push(setProfileUiState(key, value, expectedGeneration));
  }
  await Promise.all(writes);
  await invokeProfile("mark_ui_state_migrated");
  for (const legacyKey of Object.values(LEGACY_KEYS)) {
    try {
      localStorage.removeItem(legacyKey);
    } catch {
      // best effort — a per-viewer convenience key, not state anything else depends on
    }
  }
}

/** Fetches what `migrateLegacyProfileUiState` needs and runs it — the one call every reader of a
 * migrated key makes before its own read, so it never matters which one happens to run first.
 * Calling this from more than one place at once is safe: `migrateLegacyProfileUiState` is
 * idempotent (a second, concurrent migration just overwrites the same values and re-marks an
 * already-true flag), so there is no need to coordinate between callers. */
export async function ensureUiStateMigrated(): Promise<number> {
  const generation = await getCurrentGeneration();
  const alreadyMigrated = await invokeProfile("is_ui_state_migrated");
  await migrateLegacyProfileUiState(generation, alreadyMigrated);
  return generation;
}
