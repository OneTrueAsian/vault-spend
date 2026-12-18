// E2E test (VS-121), part "cards": cards added through Add widget, figures matching the Household page, sizes and a restart.
// The checks live in lib/dashboardHouseholdCards.mjs; the spec is split so each part fits the runner's 60-second ceiling.
// Run all of them with: node e2e/run-all.mjs --spec=444 --concurrency=1

globalThis.VS444_SHARD = "cards";
await import("./lib/dashboardHouseholdCards.mjs");
