// E2E test (VS-120), part "min" of 4: screenshots and layout checks at each card's narrowest Size.
// The checks live in lib/dashboardInvestmentCards.mjs; the spec is split so each part fits the runner's 60-second ceiling.
// Run all four with: node e2e/run-all.mjs --spec=441 --concurrency=1

globalThis.VS441_SHARD = "min";
await import("./lib/dashboardInvestmentCards.mjs");
