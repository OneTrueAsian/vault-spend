// Runs smoke.mjs + every feature*.mjs spec with bounded concurrency,
// with exclusive desktop resources protected by classification and source-bound approval.
// Isolated SQLite files and driver ports do not isolate OS foreground, keyboard or pointer state.
//
// Usage:
//   node e2e/run-all.mjs                 # Windows: four specs at once, each on a hidden desktop of its own (lib/desktops.mjs)
//   node e2e/run-all.mjs --desktops=1    # the same, one spec at a time
//   node e2e/run-all.mjs --concurrency=8  # classified schedule on the real desktop
//   node e2e/run-all.mjs --concurrency=1  # one at a time on the real desktop
//   node e2e/run-all.mjs --spec=75,77      # only matching feature numbers
//   node e2e/run-all.mjs --spec=smoke      # quick launch check
//   node e2e/run-all.mjs --list            # show selected specs without launching
//   node e2e/run-all.mjs --shard=2/6       # only the second of six balanced slices (see lib/specShard.mjs)
//
// Off Windows, or with --concurrency, --schedule, --shard or --retry-failed, specs run on the real desktop.
// Six is then the pool limit inherited from the historical "reduce E2E testing time"
// measurements. Current source-bound approvals determine whether any specs can
// share that pool; without them the classified run is serial regardless of this limit.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { makeTempDir, removeStaleDirs } from "./lib/tempDir.mjs";
import { needsRealDesktop, parseDesktops, parseSkipRealDesktop, runOnDesktops, startDesktopWorker } from "./lib/desktops.mjs";
import { runSpec } from "./lib/runSpec.mjs";
import { resolveSpecTimeout } from "./lib/specTimeout.mjs";
import { BUILD_MODE, exePath, lastRunPath, lockDir, recordPath, repoRoot } from "./lib/accessPaths.mjs";
import { collectInputs, readToolchain } from "./lib/buildIdentity.mjs";
import { GuardRefusal, beginGuardedRun } from "./lib/runGuard.mjs";
import { classifySpecs, createApprovalContext, runSchedule } from "./lib/scheduler.mjs";
import { matchesSelector } from "./lib/specSelectors.mjs";
import { actionRepeatsOf, parseRetryOptions, retryFailuresInIsolation, serializeExecutedResult } from "./lib/isolatedRetry.mjs";
import { parseShard, shardSpecs } from "./lib/specShard.mjs";
import { countKept, keptBySpec, startKeptRun } from "./lib/keepScreens.mjs";

const e2eDir = path.dirname(fileURLToPath(import.meta.url));

const concurrencyArg = process.argv.find((a) => a.startsWith("--concurrency="));
const concurrency = concurrencyArg ? Number(concurrencyArg.split("=")[1]) : 6;
if (!Number.isInteger(concurrency) || concurrency < 1) {
  console.error(`--concurrency must be a positive integer, got "${concurrencyArg}"`);
  process.exit(1);
}

let desktops, skipRealDesktop;
try { desktops = parseDesktops(process.argv); skipRealDesktop = parseSkipRealDesktop(process.argv); } catch (error) { console.error(error.message); process.exit(1); }

// --retry-failed[=N]: run each failed spec once more, alone, after the whole run (at most N specs, default 3; needs --concurrency=1). A spec that then passes is
// reported as flaky with its first failure in full; one that fails again stays failed. Off by default; the hosted full gate turns it on.
let retryOptions;
try { retryOptions = parseRetryOptions(process.argv, concurrency); } catch (error) { console.error(error.message); process.exit(1); }

// --schedule=pool: explicit diagnostic bypass; at concurrency >1 it never counts as acceptance.
// --schedule=classified: only specs listed parallel-safe in e2e/spec-classification.json share the pool; every other spec is exclusive
// and runs completely alone, after the pool has drained. Default; names without current approval are exclusive.
const scheduleArg = process.argv.find((a) => a.startsWith("--schedule="));
const schedule = scheduleArg ? scheduleArg.split("=")[1] : "classified";
if (!["pool", "classified"].includes(schedule)) {
  console.error(`--schedule must be "pool" or "classified", got "${scheduleArg.split("=")[1]}"`);
  process.exit(1);
}

// A spec hanging (a WebDriver session that never resolves, a blocking
// native dialog nothing dismisses) used to be able to stall this runner
// indefinitely — one stuck worker slot, forever. The default ceiling and bounded
// hosted override are defined in specTimeout.mjs; a timeout records a failure.
const SPEC_TIMEOUT_MS = resolveSpecTimeout();

const allSpecs = ["smoke.mjs", ...fs.readdirSync(e2eDir).filter((f) => /^feature\d+.*\.mjs$/.test(f)).sort(
  (a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]),
)];
const specArg = process.argv.find((a) => a.startsWith("--spec="));
const selectors = specArg?.slice("--spec=".length).split(",").map((s) => s.trim()).filter(Boolean);
if (specArg && !selectors?.length) {
  console.error("--spec needs a comma-separated list of feature numbers, names, or smoke");
  process.exit(1);
}
if (selectors) {
  for (const selector of selectors) {
    if (!allSpecs.some((name) => matchesSelector(name, selector))) {
      console.error(`No E2E spec matches "${selector}". Use --list to see available specs.`);
      process.exit(1);
    }
  }
}
const selectedSpecs = selectors ? allSpecs.filter((name) => selectors.some((selector) => matchesSelector(name, selector))) : allSpecs;
// --shard=2/6: only this slice of the selected specs (hosted jobs each run their own slice at the same time). The split uses the
// committed spec-weights.json, never local timings, so every shard computes the same partition.
let shard;
try { shard = parseShard(process.argv); } catch (error) { console.error(error.message); process.exit(1); }
let shardWeights = {};
try { shardWeights = JSON.parse(fs.readFileSync(path.join(e2eDir, "spec-weights.json"), "utf8")).weights ?? {}; } catch { /* no weights yet: an even split by count */ }
const shardedSpecs = shard ? shardSpecs(selectedSpecs, shardWeights, shard) : selectedSpecs;
const skipped = skipRealDesktop ? shardedSpecs.filter((name) => needsRealDesktop(path.join(e2eDir, name))) : [];
const specs = shardedSpecs.filter((name) => !skipped.includes(name));
let classification;
try { classification = JSON.parse(fs.readFileSync(path.join(e2eDir, "spec-classification.json"), "utf8")); } catch { classification = undefined; } // unreadable: everything exclusive
let effectiveClassification = schedule === "classified" ? classification : { parallelSafe: specs };
let approvalContext = schedule === "classified" ? {} : undefined;
let classes = classifySpecs(specs, effectiveClassification, approvalContext);
if (process.argv.includes("--list")) {
  console.log(scheduleArg && schedule === "classified"
    ? specs.map((name) => `${name}  [${classes.parallel.includes(name) ? "parallel-safe" : "exclusive"}]`).join("\n")
    : specs.join("\n"));
  process.exit(0);
}

// Longest-first scheduling: sort specs by their last recorded duration
// (descending) so the slowest ones start first instead of landing wherever
// numeric file order happens to put them — a slow spec starting last can
// leave every other worker idle while the whole run waits on just it. Specs
// with no recorded duration yet (a fresh checkout, or a spec added since
// the last successful run) keep their natural file order, appended after
// everything we do have data for. On a brand new checkout with no history
// file at all, every spec is "unknown" and this degrades to the original
// plain file-order behavior.
const DURATIONS_PATH = path.join(e2eDir, ".e2e-durations.json");

function loadDurations() {
  try {
    return JSON.parse(fs.readFileSync(DURATIONS_PATH, "utf8"));
  } catch {
    return {};
  }
}

function saveDurations(map) {
  try {
    fs.writeFileSync(DURATIONS_PATH, JSON.stringify(map, null, 2) + "\n");
  } catch {
    /* best effort — scheduling data is an optimization, not correctness */
  }
}

const RUNS_ROOT = path.join(os.tmpdir(), "vaultspend-e2e-runs");
// A run killed before it could clean up leaves its folder behind; delete those once they are clearly not a
// run still going on alongside this one.
removeStaleDirs(RUNS_ROOT, 6 * 60 * 60 * 1000);
fs.mkdirSync(RUNS_ROOT, { recursive: true });
const runTempDir = makeTempDir("run-", { base: RUNS_ROOT });
const specOptions = () => ({ e2eDir, runTempDir, keptRunDir, timeoutMs: SPEC_TIMEOUT_MS });

// Scheduling lives in lib/scheduler.mjs (bounded pool for parallel-safe specs, exclusive specs alone); this adds the progress lines.
async function runAndReport(name, run = (spec) => runSpec(spec, specOptions())) {
  console.log(`start  ${name}`);
  const result = await run(name);
  console.log(`${result.code === 0 ? "PASS  " : "FAIL  "} ${name} (${(result.durationMs / 1000).toFixed(1)}s)`);
  return result;
}

const knownDurations = loadDurations();

// Exclusive access to the shared executable for the whole run, and proof that the executable is the one built from the current
// inputs. A refusal changes nothing and starts nothing. --wait queues behind a build or another run instead of refusing.
let guard;
try {
  guard = await beginGuardedRun({
    operation: "desktop-run", lockDir, exePath, recordPath, collectInputs: () => collectInputs(repoRoot), toolchain: readToolchain(), mode: BUILD_MODE,
    wait: process.argv.includes("--wait"), timeoutMs: 30 * 60 * 1000, allowStale: process.argv.includes("--allow-stale-artifact"),
  });
} catch (error) {
  if (error instanceof GuardRefusal || error.name === "AccessHeldError" || error.name === "AccessTimeoutError") { console.error(error.message); process.exit(2); }
  throw error;
}
process.once("SIGINT", () => { guard.abort(); process.exit(130); });
if (guard.artifact.status === "unknown") console.log(`Note: ${guard.artifact.reason} Results are labelled artifact=unknown. Use "npm run build:app" to record it.`);
else if (guard.artifact.status === "stale") console.log(`WARNING: running against a stale executable (--allow-stale-artifact). ${guard.artifact.reason}`);
// --keep-screens: every screenshot a spec saves is also copied to target/e2e-shots/<run>/<spec>/ for npm run e2e:review (newest 3 runs kept).
const keptRunDir = process.argv.includes("--keep-screens") ? startKeptRun(path.join(repoRoot, "target", "e2e-shots")) : null;

const overallStart = Date.now();
const realDesktop = new Set(desktops ? specs.filter((name) => needsRealDesktop(path.join(e2eDir, name))) : []);
if (!desktops && schedule === "classified") {
  // No registry, unreadable receipt or legacy names alone can grant parallel execution.
  let registry = {};
  try {
    registry = JSON.parse(fs.readFileSync(path.join(e2eDir, "parallel-approvals.json"), "utf8"));
    const verified = {};
    for (const [id, reference] of Object.entries(registry.receipts ?? {})) {
      try {
        const bytes = fs.readFileSync(path.resolve(repoRoot, reference.path));
        if (crypto.createHash("sha256").update(bytes).digest("hex") !== reference.sha256) continue;
        const r = JSON.parse(bytes);
        if (r.identity?.buildKey !== r.approvalBinding?.buildKey || r.identity?.exeSha256 !== r.approvalBinding?.exeSha256
          || !Number.isFinite(Date.parse(r.identity?.startedAt)) || !Number.isFinite(Date.parse(r.identity?.finishedAt))
          || Date.parse(r.identity.finishedAt) <= Date.parse(r.identity.startedAt)) continue;
        // Explicit pool diagnostics cannot count as regression acceptance. Their source-valid, all-passing raw evidence
        // can nevertheless support a separately reviewed approval; do not hide any other invalidation.
        const validProof = r.valid === true || (r.sourceValid === true && r.problems?.length === 1 && r.problems[0].kind === "unapproved-parallel-pool");
        verified[id] = { id, runId: `${r.identity.startedAt}|${r.identity.finishedAt}`, receiptSha256: reference.sha256, valid: validProof, concurrency: r.concurrency, binding: r.approvalBinding, specs: r.selected, results: r.executed };
      } catch { /* missing/malformed evidence cannot grant approval */ }
    }
    registry.receipts = verified;
  } catch { registry = {}; }
  approvalContext = createApprovalContext({ inputs: guard.inputs(), identity: guard.identity(), registry });
  approvalContext.concurrency = concurrency;
  effectiveClassification = { ...classification, approvals: registry.approvals ?? {} };
  classes = classifySpecs(specs, effectiveClassification, approvalContext);
}
console.log(desktops
  ? `Running ${specs.length} specs: ${specs.length - realDesktop.size} across ${desktops} desktops, then ${realDesktop.size} on the real desktop one at a time...\n`
  : schedule === "classified"
  ? `Running ${specs.length} specs${shard ? ` (shard ${shard.index} of ${shard.total})` : ""}, classified: ${classes.parallel.length} parallel-safe at concurrency ${concurrency}, then ${classes.exclusive.length} exclusive one at a time...\n`
  : `Running ${specs.length} specs${shard ? ` (shard ${shard.index} of ${shard.total})` : ""} with concurrency ${concurrency}...\n`);
const scheduled = desktops
  ? await runOnDesktops({
    specs, realDesktop, desktops, durations: knownDurations,
    startWorker: async (index) => {
      const worker = await startDesktopWorker(index, { ...specOptions(), log: (line) => console.log(line) });
      return { run: (name) => runAndReport(name, worker.run), close: worker.close };
    },
    runReal: (name) => runAndReport(name),
  })
  : await runSchedule({ specs, classification: effectiveClassification, approvalContext, concurrency, run: (name) => runAndReport(name), durations: knownDurations });
let results = scheduled, flaky = [], retrySkipped;
if (retryOptions.enabled) {
  ({ results, flaky, skipped: retrySkipped } = await retryFailuresInIsolation({
    results: scheduled, budget: retryOptions.budget,
    run: (name) => { console.log(`retry  ${name} (alone, after its first failure)`); return runAndReport(name); },
  }));
}
const totalSeconds = ((Date.now() - overallStart) / 1000).toFixed(1);
const verdict = await guard.finish();
const sourceValid = verdict.valid;
if (schedule === "pool" && concurrency > 1) {
  verdict.valid = false;
  verdict.problems.push({ kind: "unapproved-parallel-pool", reason: "Explicit pool execution bypasses exclusive classifications; diagnostic evidence only, never full regression acceptance." });
}

// Only trust timings from specs that actually ran to a normal exit — a
// killed-on-timeout duration is an artifact of the timeout, not the spec,
// and would poison future scheduling by making it look permanently slow.
const updatedDurations = { ...knownDurations };
for (const r of results) {
  if (r.code === 0) updatedDurations[r.name] = r.durationMs;
}
// Times measured with several specs sharing the machine are inflated, so a desktops run does not record them.
if (!desktops) saveDurations(updatedDurations);

const failed = results.filter((r) => r.code !== 0);
console.log(`\n${results.length - failed.length}/${results.length} passed in ${totalSeconds}s (${desktops ? `${desktops} desktops` : `concurrency ${concurrency}`})${flaky.length > 0 ? `; ${flaky.length} passed only on a retry, see FLAKY below` : ""}`);
if (skipped.length > 0) console.log(`NOT RUN (--skip-real-desktop): ${skipped.join(", ")}. Run them on the real desktop with --spec= when you are away from the PC.`);
const slowest = [...results].sort((a, b) => b.durationMs - a.durationMs).slice(0, 5);
console.log("Slowest specs: " + slowest.map((r) => `${r.name} ${(r.durationMs / 1000).toFixed(1)}s`).join(", "));
const keptPerSpec = keptRunDir ? keptBySpec(keptRunDir, results.map((r) => r.name)) : [];
if (keptRunDir) {
  console.log(`Screenshots kept: ${countKept(keptRunDir)} in ${keptRunDir} (review with: npm run e2e:review)`);
  const none = keptPerSpec.filter((k) => k.count === 0).map((k) => k.spec);
  // Not reviewed is not reviewed-and-clean: name them, so nobody reads an empty review as a pass.
  if (none.length) console.log(`No screenshots kept for ${none.length} spec(s), so the local review cannot cover them: ${none.join(", ")}. Some specs save screenshots only when their own variable is set (see e2e/README.md).`);
}
// A launch that stalls before its page loads is retried by harness.mjs. That is worth knowing about even
// when every spec then passes, so count the reports the specs printed.
const launchRetries = results.reduce((n, r) => n + (r.output.match(/\[harness\] launch retry/g)?.length ?? 0), 0);
if (launchRetries > 0) console.log(`Launch retries this run: ${launchRetries} (a driver/webview stall before any page loaded; see e2e/harness.mjs)`);
// A click or key press a spec had to do again inside a step is counted the same way (actUntil.mjs). Informational: it never changes the verdict.
const actionRepeats = results.reduce((n, r) => n + actionRepeatsOf(r), 0);
if (actionRepeats > 0) console.log(`Repeated actions inside specs this run: ${actionRepeats} (see [harness] action repeated lines)`);
const timeouts = results.filter((r) => r.output.includes("[run-all] TIMED OUT")).length;
// Identity of what these results are evidence for: the build key and executable they ran against, and whether they remain valid.
console.log(`Artifact: ${verdict.identity.artifactStatus}, executable SHA-256 ${verdict.identity.exeSha256}, build key ${verdict.identity.buildKey?.slice(0, 16) ?? "unavailable"}, test key ${verdict.identity.testKey?.slice(0, 16) ?? "unavailable"}`);
try {
  fs.mkdirSync(path.dirname(lastRunPath), { recursive: true });
  fs.writeFileSync(lastRunPath, JSON.stringify({
    identity: verdict.identity, validationManifest: verdict.validationManifest, approvalBinding: approvalContext?.binding ?? createApprovalContext({ inputs: verdict.validationManifest?.before, identity: verdict.identity }).binding, sourceValid, valid: verdict.valid, problems: verdict.problems,
    ...(desktops ? { schedule: "desktops", desktops, realDesktop: [...realDesktop], skipped } : { schedule, parallelSafe: classes.parallel.length, exclusive: classes.exclusive.length, concurrency }), specTimeoutMs: SPEC_TIMEOUT_MS, elapsedSeconds: Number(totalSeconds), launchRetries, actionRepeats, timeouts,
    selected: specs, executed: results.map(serializeExecutedResult),
    ...(keptRunDir ? { keptScreens: { dir: keptRunDir, count: countKept(keptRunDir), perSpec: keptPerSpec } } : {}),
  }, null, 2) + "\n");
} catch { /* the record is evidence for the report, not part of the verdict */ }
if (retrySkipped) console.log(`\nNOT RETRIED: ${retrySkipped}`);
if (flaky.length > 0) {
  // These passed on their retry, so the run passes, but each one failed once on this build: an intermittent failure to investigate, not to ignore.
  console.log(`\nFLAKY (failed once, then passed when run alone): ${flaky.map((f) => f.name).join(", ")}`);
  for (const f of flaky) {
    console.log(`\n=== first failure of ${f.name} (exit ${f.firstFailure.code}, ${(f.firstFailure.durationMs / 1000).toFixed(1)}s); passed alone in ${(f.retry.durationMs / 1000).toFixed(1)}s ===`);
    console.log(f.firstFailure.output);
  }
}
if (failed.length > 0) {
  console.log("\nFAILURES:");
  for (const f of failed) {
    console.log(`\n=== ${f.name} (exit ${f.code}) ===`);
    console.log(f.output);
  }
}
if (!verdict.valid) {
  console.log("\nINVALID EVIDENCE: artifact provenance is untrusted or validation inputs/executable changed during the run:");
  for (const p of verdict.problems) console.log(`  - ${p.kind}${p.changed ? ` changed: ${[...p.changed, ...p.added].join(", ")}` : ""}${p.removed?.length ? ` removed: ${p.removed.join(", ")}` : ""}${p.after !== undefined ? ` (SHA-256 ${p.before} -> ${p.after ?? "missing"})` : ""}`);
}
if (failed.length > 0) process.exit(1);
if (!verdict.valid) process.exit(3);
