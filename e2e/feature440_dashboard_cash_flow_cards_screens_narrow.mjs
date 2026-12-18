// E2E test (VS-119), part "narrow" of 3: screenshots and layout checks at 800x600 and at each card's smallest Size.
// The checks live in lib/dashboardCashFlowCards.mjs; the spec is split so each part fits the runner's 60-second ceiling.
// Run all three with: node e2e/run-all.mjs --spec=440 --concurrency=1

globalThis.VS440_SHARD = "narrow";
await import("./lib/dashboardCashFlowCards.mjs");
