// E2E test (VS-151), part "layouts" of 4: cross-row drops and the hero slot.
// The checks live in lib/dashboardPointerDrag.mjs; the spec is split so each part fits the runner's 60-second ceiling.
// Run all four with: node e2e/run-all.mjs --spec=435 --concurrency=1

globalThis.VS435_SHARD = "layouts";
await import("./lib/dashboardPointerDrag.mjs");
