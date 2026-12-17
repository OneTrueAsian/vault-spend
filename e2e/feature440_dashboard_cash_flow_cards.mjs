// E2E test (VS-119), part "behaviour" of 3: the figures equal the Cash Flow page, the choices and a restart, and each card's link.
// The checks live in lib/dashboardCashFlowCards.mjs; the spec is split so each part fits the runner's 60-second ceiling.
// Run all three with: node e2e/run-all.mjs --spec=440 --concurrency=1

globalThis.VS440_SHARD = "behaviour";
await import("./lib/dashboardCashFlowCards.mjs");
