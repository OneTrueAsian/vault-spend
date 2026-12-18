// E2E test (VS-121), part "pinswide": screenshots of the pin buttons at 1280x800.
// The checks live in lib/dashboardAccountsCards.mjs; the spec is split so each part fits the runner's 60-second ceiling.
// Run all of them with: node e2e/run-all.mjs --spec=443 --concurrency=1

globalThis.VS443_SHARD = "pinswide";
await import("./lib/dashboardAccountsCards.mjs");
