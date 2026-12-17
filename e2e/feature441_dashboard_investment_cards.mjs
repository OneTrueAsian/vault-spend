// E2E test (VS-120), part "behaviour" of 3: the figures equal the Investments page, a holding change, a restart, each link and the pinned card.
// The checks live in lib/dashboardInvestmentCards.mjs; the spec is split so each part fits the runner's 60-second ceiling.
// Run all three with: node e2e/run-all.mjs --spec=441 --concurrency=1

globalThis.VS441_SHARD = "behaviour";
await import("./lib/dashboardInvestmentCards.mjs");
