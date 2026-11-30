// E2E test (VS-151), part "core" of 4: mouse drags: live reorder, Esc, no-drag controls, outside release, one save per drop.
// The checks live in lib/dashboardPointerDrag.mjs; the spec is split so each part fits the runner's 60-second ceiling.
// Run all four with: node e2e/run-all.mjs --spec=435 --concurrency=1

globalThis.VS435_SHARD = "core";
await import("./lib/dashboardPointerDrag.mjs");
