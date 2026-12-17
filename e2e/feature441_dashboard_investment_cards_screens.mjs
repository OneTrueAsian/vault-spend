// E2E test (VS-120), part "wide" of 3: screenshots and layout checks at 1280x800.
// The checks live in lib/dashboardInvestmentCards.mjs; the spec is split so each part fits the runner's 60-second ceiling.
// Run all three with: node e2e/run-all.mjs --spec=441 --concurrency=1

globalThis.VS441_SHARD = "wide";
await import("./lib/dashboardInvestmentCards.mjs");
