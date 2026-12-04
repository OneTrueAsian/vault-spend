// E2E test (VS-151), part "narrow" of 4: the phone-width list, resizing mid-drag, and the held-card outline in each style.
// The checks live in lib/dashboardPointerDrag.mjs; the spec is split so each part fits the runner's 60-second ceiling.
// Run all four with: node e2e/run-all.mjs --spec=435 --concurrency=1

globalThis.VS435_SHARD = "narrow";
await import("./lib/dashboardPointerDrag.mjs");
