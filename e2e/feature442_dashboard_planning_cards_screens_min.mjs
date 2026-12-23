// E2E test (VS-121), part "min": screenshots and layout checks at each card's narrowest Size.
// The checks live in lib/dashboardPlanningCards.mjs; the spec is split so each part fits the runner's 60-second ceiling.
// Run all of them with: node e2e/run-all.mjs --spec=442 --concurrency=1

globalThis.VS442_SHARD = "min";
await import("./lib/dashboardPlanningCards.mjs");
