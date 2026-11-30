// E2E test (VS-151), part "input" of 4: touch, keyboard, Hide amounts, Safe to spend off, leaving Customize.
// The checks live in lib/dashboardPointerDrag.mjs; the spec is split so each part fits the runner's 60-second ceiling.
// Run all four with: node e2e/run-all.mjs --spec=435 --concurrency=1

globalThis.VS435_SHARD = "input";
await import("./lib/dashboardPointerDrag.mjs");
