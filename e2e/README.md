# E2E testing (WebDriver, real compiled app)

Mobile specs 171–172 add Settings management and the production viewer’s pairing/refresh flow. Spec 172 runs native Edge against a loopback test proxy that validates the compiled service’s HTTPS certificate and holds its cookie only in that isolated client. It exercises real projection/storage and browser UI; it does not establish browser TLS trust, Secure-cookie compatibility or physical phone acceptance. No global CA is installed.

Mobile specs 167–170 exercise approved-device reads and deterministic authorization races through the compiled HTTPS service. Their shared helpers trust only a disposable fixture CA in the Node client; no global CA or firewall modification is made. Debug race actors require `VAULTSPEND_DB_DIR` to match the managed test directory and are excluded from release. The confirmation spec also checks six compiled theme variants with Axe and captures screenshots under `VAULTSPEND_MOBILE_TASK6_OUTPUT` (default: an OS temporary folder).

Real UI automation for Vault Spend, driven through Tauri's official WebDriver
support (`tauri-driver` + Microsoft Edge WebDriver, since the app uses
WebView2 on Windows). No headless-browser stand-in — this drives the actual
compiled `.exe`, IPC included.

## One-time machine setup (already done on this machine)

- `cargo install tauri-driver --version 2.2.0 --locked` — installed to `~/.cargo/bin/tauri-driver.exe`.
- Microsoft Edge WebDriver matching the installed WebView2 Runtime version
  (check installed version via the `EdgeWebView\Application` folder under
  `C:\Program Files (x86)\Microsoft\`). Download from
  `https://msedgedriver.microsoft.com/<version>/edgedriver_win64.zip` (the
  older `msedgedriver.azureedge.net` CDN is dead — use this host) and drop
  `msedgedriver.exe` into `~/.cargo/bin` too. If WebView2 auto-updates past
  this driver's version, re-download matching the new version.
- `npm install --save-dev webdriverio` (already in `package.json`).

Spec 172 also launches the installed Microsoft Edge browser, whose version can differ from WebView2.
Keep its matching, Microsoft-signed EdgeDriver separately and set `MSEDGEDRIVER` for the current shell;
the Tauri harness continues using the driver in `CARGO_HOME/bin` (or `~/.cargo/bin`). For example, in PowerShell:

```powershell
$env:MSEDGEDRIVER = 'C:\path\to\browser-matched\msedgedriver.exe'
npm run e2e
```

Check the actual browser and driver versions before a measurement window. Their first three version
components must match, as described in [Microsoft's WebDriver setup](https://learn.microsoft.com/en-us/microsoft-edge/webdriver/).
Do not replace the working Tauri driver merely to repair a standalone-browser mismatch.

## Before running any spec

Tauri automation sessions start at `about:blank` (like a browser session) —
`launchApp()` in `harness.mjs` handles navigating to the app and waiting for
it to render, so specs don't need to.

For local desktop tests, use the managed build:

```
npm run build:app
```

The wrapper runs `npx tauri build --debug --no-bundle` under exclusive access
when it needs to build a current executable. It reuses the executable when
the recorded inputs and binary match. The Tauri build pipeline embeds the
frontend assets that desktop tests need.

## Data safety

Every `launchApp()` call generates a fresh, throwaway SQLite database in a
temp directory (via `VAULTSPEND_DB_DIR`, read in `src-tauri/src/lib.rs`'s
`setup()`) — **tests never touch the user's real AppData database.** This
is a one-line env-var escape hatch with zero effect on normal launches
(unset in every real use of the app).

## Temp files are always deleted

Every throwaway folder a spec or tool makes must come from `makeTempDir(prefix)` in `lib/tempDir.mjs`,
never a bare `fs.mkdtempSync(path.join(os.tmpdir(), …))`. Those folders are deleted when the process
exits, whether the spec passed or failed. To keep them for debugging a failure, run with
`VAULTSPEND_KEEP_E2E_TEMP=1` (`run-all.mjs` then prints where each spec's files are).

This matters because each app launch costs a WebView2 profile: msedgedriver makes a `scoped_dir*` folder
holding an `EBWebView` profile for every session and rarely gets the clean shutdown it needs to delete it.
Before October 2026 these, plus the database folders of failed specs, grew the temp folder to hundreds of
gigabytes. Three layers now stop that:

- `launchApp()` points tauri-driver's `TEMP`/`TMP` at a folder of that launch's own, so msedgedriver's
  `scoped_dir*` lands there, and `close()` kills the whole driver tree and deletes the folder.
- `run-all.mjs` (and `stress.mjs`) give every spec its own `TEMP`/`TMP` folder and delete it when the spec
  ends, including a spec killed on timeout whose own exit cleanup never ran. Folders left by a run that
  was itself killed are swept from `%TEMP%\vaultspend-e2e-runs` by a later run once 6 hours old.
- Specs and tools that start msedgedriver themselves (feature172, `tools/mobile/test_mobile_*`) give it an
  isolated temp folder too.

Screenshot folders follow the same rule: set the spec's own output variable (`VS_SCREENS_DIR`,
`VS_T9_SHOTS`, `COMPARISONS_SHOTS_DIR`, …) to keep screenshots somewhere permanent.

## Keeping and reviewing a run's screenshots

`npm run e2e -- --spec=<specs> --keep-screens` also copies every screenshot a spec saves through the harness session
(`saveScreenshot`) into `target/e2e-shots/<run start, UTC>/<spec>/`. The harness does this when `VAULTSPEND_SHOTS_DIR` is
set, which the runner sets per spec; each spec's own screenshot file and folder are unchanged, and without the switch nothing
changes. The newest three runs are kept. The run report prints `Screenshots kept: N in <folder>` and
`target\e2e-last-run.json` records `keptScreens` (with a per-spec count). Mobile Playwright captures and pixel measurements
(`takeScreenshot`) are not kept. About twenty specs save screenshots only when their own variable is set (for example
`VS_M5_SHOTS`, `VAULTSPEND_E2E_SHOTS`, `VS_QA_COMPLETION_SHOTS`, `VS_TASK7_SHOTS`; `grep -rn "process.env.*SHOTS\|_OUTPUT" e2e`
lists them). The report names every spec that kept no screenshots; set that spec's variable too if you need its screenshots
reviewed. A spec that kept none has not been reviewed, which is not the same as passing review.

`npm run e2e:review -- [folder]` then reviews every PNG in the folder (default: the newest kept run) with a local vision model,
Ollama's `qwen4` with thinking off, and writes `summary.md` (counts plus only the flagged and unsure screenshots) and
`verdicts.json` into it. It takes about 5 seconds per screenshot and unloads the model when done. Run it after an E2E run, never
during one. If Ollama is not answering on this machine, it starts `ollama serve` in the background (from PATH or the default install folder), waits up to 30 seconds and leaves it running. Exit 0 when reviewed, 3 when Ollama still cannot be reached or the model is missing, 1 otherwise; `--host=` and `--model=` override the
defaults. It works on any folder of screenshots, such as a UAT capture.

To review E2E or UAT screenshots, run the specs with `--keep-screens` (or use the UAT shots folder), then `npm run e2e:review -- [folder]`, read its `summary.md`, and open only the flagged screenshots plus at least two passed ones per spec. The review starts Ollama itself if it is not running; if it still cannot run (exit 3), open the screenshots directly. A local pass is a hint, never acceptance or sign-off, and it does not notice missing content (spec DOM checks cover that). Measured on 19 November 2026 against 254 hand-labelled screenshots from a full QA audit: it sent 34 of 40 real defects for a look, but also 65 of 98 screens a person had cleared, so most flags on a real run are not defects. It reports only six kinds of problem (text over text, text or buttons cut off at a side edge, an amount split across two lines, a table that lost its row labels, a patch in the wrong theme, raw technical text like NaN); "unsure" means the model saw something but was not sure.

## Running a spec

`enableProtectionThroughUI` returns after clicking Finish, which starts asynchronous
encryption/conversion. Tests asserting completed conversion must call
`waitForProtectionSetupCompletion` before their existing Settings/banner checks.
It waits for the setup wizard to close, bounded at the same 45-second allowance
used by protected-profile setup in the change-password helper, and logs elapsed
conversion time. Crash/failpoint tests must keep using the start-only helper so
they can stop the operation before completion. Post-conversion privacy and UI
assertions retain their own deadlines.

```
node e2e/smoke.mjs
```

Each `.mjs` file under `e2e/` is a small standalone script (no `@wdio/cli`
config/runner) — `import { launchApp } from "./harness.mjs"`, do things with
`app.browser` (a `webdriverio` remote client), then `await app.close()`.
`app.browser.$(selector)` / `$$(selector)` are plain CSS selectors against
the real rendered DOM.

`launchApp()` sets the window to 1280x800 (`DEFAULT_WINDOW_SIZE` in
`harness.mjs`) before the spec starts. The window opens at 800x600, and below
1000px wide the sidebar shows icons only (its names stay in the page, as each
tab's `aria-label` and visually hidden text, so `button*=Settings` still
finds a tab). A spec that needs the narrow layout calls
`browser.setWindowSize(800, 600)` itself; `launchApp({ windowSize: null })`
keeps the size the window opened at. The launch prints the size the window
ended at (`[harness] window 1280x800`) and fails at once if it isn't the size
asked for, rather than letting the spec fail later in the narrow layout.

To switch visual style the way a person does, use `chooseStyle(browser,
"Retro", "retro")` from `harness.mjs`: it opens Settings, waits for that
style's row, chooses it and waits until it applies.

Dates on screen are written out ("Oct 4", or "Oct 4, 2025" for another year), the way
`formatDisplayDate` in `src/shared/lib/format.ts` shows them; `displayDate` in `lib/dates.mjs` gives the text to
expect. Every date field is `DateField` and every month field `MonthField`: a text box in the
region's own order ("10/04/2026", "04/10/2026", "2026/10/04") with a calendar the app draws beside it;
there is no native date or month control, so nothing in a spec may select `input[type="date"]` or
`input[type="month"]`. The box's own text is regional, so never read the stored value from `input.value`:
the wrapper carries it as `data-value` (`YYYY-MM-DD` or `YYYY-MM`). `lib/dateFields.mjs` reads a field
(`readDateField`, `readDateValue`, `waitForDateFieldText`, `waitForDateValue`); `lib/dateFieldInput.mjs`
fills one through its visible controls (`typeDate`, `openCalendar`, `pickCalendarDay`) and is separate
because typing uses the shared keyboard. A field accepts a pasted canonical `YYYY-MM-DD` in every region,
so a spec types ISO text; set the box's text with the native setter plus an `input` event, or use
`typeDate` (WebDriver `setValue` appends to a React-controlled box instead of replacing it). The field
reports a date only once the text is a complete, valid date in range. Calendar behaviour is covered by
`feature370`/`feature372` (workflows) and `feature371_calendar_visual_*` (one spec per style: six theme
combinations at 1280x800 and 720x520, with Axe and screenshots in `VS_SCREENS_DIR`). Axe's `target-size` rule is
the one rule not run on the calendar as a whole: it runs alone, and only its "obscured by something outside the
calendar" finding (the dialog beneath the top-layer popup) is accepted and counted; the matrix replaces it with
browser hit-testing of every fully visible control, a negative control, real coordinate clicks and a scrolled-popup
pass (`lib/calendarHits.mjs`). `feature373_calendar_contrast_*` measures text contrast numerically from the real
composited background in each hover and focus state and Futuristic accent (`lib/calendarContrast.mjs`); it is a
sample, not a proof for every backdrop. Exported files keep
`YYYY-MM-DD`.

Moving transactions to another account: use the selection bar's **Move to account** action or a row's Account menu. Specs `feature374`–`feature382` cover recent moves, historical correction from recorded checkpoints, explicit current-balance confirmation for unknown history, genuine blockers, bulk selection, idempotent retry, profile protection, six-theme contrast/keyboard/layout checks, restart persistence, credit balances and focus restoration. Ordinary bulk actions keep their 250-row limit; **Select all … to move** selects up to 10,000 for moving only. `lib/moveTransactions.mjs` prepares isolated fixtures; `lib/moveVisualMatrix.mjs` uses the shared composited-background sampler in `lib/calendarContrast.mjs`. Older transactions are not blanket-blocked: recorded history is corrected automatically, and opaque history requests explicit balances. Screenshot evidence is written to temporary output folders or the explicit evidence directory.

## Building and running without stepping on each other

Two things share one executable (`target\debug\vaultspend.exe`) and the `target\` folder: the Tauri build and any desktop run. Cargo
commands that use that folder (build, test, clippy) can rebuild what a desktop run is using. They take **exclusive access** (a lock
folder, `target\.vs-access`) and never stop another process. Unit tests, lint and `tsc` do not need it.

```
npm run build:app                      # the same debug Tauri build, under exclusive access; reuses the executable if every input matches
npm run build:app -- --force           # rebuild regardless
npm run access -- cargo-test -- cargo test -p budget_core -- --test-threads=1   # any command that uses target\, under exclusive access
node e2e/run-all.mjs --wait            # queue behind a build or another run instead of refusing
node e2e/run-all.mjs --allow-stale-artifact   # run anyway; the results are labelled stale
```

`build:app` records what the executable was built from: the content of every build input (tracked or untracked source, frontend and
native config, lockfiles), the Node, rustc and cargo versions and the build mode. HEAD alone is never the key. `run-all.mjs` refuses
(exit 2, nothing started) when someone holds access, or when the executable is stale, replaced after it was recorded, or missing. An
executable built some other way (for example the hosted release gate's direct `tauri build`) has no record: it runs, labelled
`artifact=unknown` for diagnostics, but unknown or explicitly allowed stale artifacts cannot count as valid acceptance (exit 3 if assertions otherwise pass). A run during which application, test or harness inputs or the executable change also ends with `INVALID EVIDENCE` (exit 3) naming the files.
Each run writes `target\e2e-last-run.json` with before/after input manifests, per-spec output, the executable's SHA-256, the build key, what was selected and executed, retries and
timeouts. Build, desktop and `with-access` holders are crash-protected: an unexpected exit or interrupted desktop run leaves the lock held because descendants may still be using the executable. Before manually removing such a lock, reconcile the recorded owner and its owned descendants; a dead parent PID alone is insufficient. Never stop another agent's processes. Legacy unprotected abandoned locks retain automatic recovery; live holders are always waited for or refused. This is cooperative repository access, not an OS policy intercepting arbitrary raw Cargo or manually launched applications.

## Choosing what to run: `select:specs`, `verify:targeted`, `verify:fast`, `verify:full`, `--schedule`

The build identity includes mobile entry files, reviewed Vite build tools, ignored local dotenv files, Cargo-home and inherited ancestor configuration (including ignored repository Cargo config), and relevant build environment settings (contents and values are hashed, never printed). Relative production imports outside reviewed roots fail closed; installed packages, including relative imports into `node_modules`, rely on lockfile identity just like bare imports. This does not audit installation tampering or universally discover arbitrary build-script inputs. The debug wrapper refuses unsupported Cargo target/output environment overrides rather than recording an old executable at the wrong location. Test/harness edits affect validation identity without forcing an application rebuild.

The retirement screen matrix loads Axe once per document when its exact owned version/API remains intact. Every inspection still runs Axe and its original rules. Reloads or replaced APIs cause reinjection; results are never cached. `VAULTSPEND_AXE_REUSE=0` retains original repeated injection for the explicitly approved diagnostic comparison. Its visual settling now observes finite animations and stable dialog geometry instead of always sleeping 450 ms, with that same 450 ms maximum allowance; missing/replaced dialogs or unsupported animation observation fail. Intentional infinite progress spinners remain observable in motion. Every matrix cell, inspection, screenshot and assertion remains. The 24 October 2026 local catalogue passed all 255 specs, including every matrix shard, with the reviewed classified scheduler. It measured 23m49s against a retained 30m53.8s serial run that failed only at standalone browser creation; the owner accepted that qualified comparison. This is not a clean all-green timing pair or a statistical reliability result. Hosted scheduling remains serial and unmeasured.

### Validation budget and evidence reuse

Follow `AGENTS.md`'s validation scope rules. During development use targeted RED/GREEN tests, then validate the stable batch once. A unit-test-only edit needs affected tests and applicable lint or type checks. A documentation-only edit needs relevant document checks. Documents embedded by production code remain application inputs.

Before an expensive run, record four things: the change since the last valid run, the requirement (file and line or explicit owner instruction), why the previous evidence cannot cover it, and estimated minutes. After a passing final regression, another full run requires a concrete behavioral or infrastructure impact explanation. A changed fingerprint alone is insufficient. Keep application, test/harness/fixture and documentation identities separate; label reused evidence and preserve all failures.

The three-run baseline/candidate protocol is for the agreed performance comparison after correctness is stable, not for every fix. Extra benchmark repetitions need explicit owner approval. Do not overlap another agent's measurement window with tests, lint, builds or additional app sessions.

Inspect the verification plan before execution. Do not use the existing cache's treatment of a test file as an application input to justify another expensive run; resolve or disclose the classification defect and run the checks affected by the actual change. Required milestone and release checks still apply.

```
npm run select:specs                  # which desktop specs the current changes can affect (vs HEAD), why, and what else is still required
npm run select:specs -- --since=main  # judge the changes against another git ref
npm run verify:targeted -- --since=<validated-ref> --plan
npm run verify:targeted -- --since=<validated-ref>
npm run verify:fast                   # tsc + lint + the FULL unit suite + only the Rust checks and desktop specs this change reaches
npm run verify:full                   # everything: unit, Rust, build, smoke and the whole desktop suite
node e2e/run-all.mjs --schedule=classified   # exclusive specs run completely alone, after the parallel-safe pool drains
```

The targeted mode resolves the supplied ref to a commit and prints the plan before execution. Use the last validated commit to include later commits and working-tree changes. Use `--since=HEAD` when reviewing uncommitted edits. Its desktop estimate uses recorded shard weights and excludes build and setup time. It stops before starting commands when it selects a full suite, a broad Rust check, or a desktop selection estimated at five minutes or more. Use `--allow-long` after the owner approves the displayed scope.

Milestone and release acceptance use their own gates. Verification reports show executed checks, reused builds, skipped checks, and checks still due. Copy the original `target/e2e-last-run.json` to the implementation evidence folder before the next desktop run replaces it. Keep the original command, inputs and run conditions with any result carried forward, and report it as reused evidence.

*Selection* (`e2e/affected-map.json`, `e2e/lib/affected.mjs`) checks audited unit test inputs first, then the reviewed desktop rules. Shared UI infrastructure, the invocation wrapper, persistence, build configuration, the harness, the runner, and unknown files select every spec. The selector considers both paths of a rename and the old path of a deletion. Cross-language fixtures can select both Rust and Vitest checks. Narrow a production rule after reviewing its consumers and the specs that cover them.

*Classification* (`e2e/spec-classification.json`, generated by `node e2e/classify-specs.mjs`; `--check` verifies it is current): a spec
whose source or imported helpers touch OS foreground, focus-sensitive menus, the pointer, the keyboard, window state or the clipboard is
exclusive; the remaining names are candidates, not runtime approvals. A spec the file does not mention is exclusive. The scan only ever adds reasons to be exclusive.
The runner defaults to `--schedule=classified`. It additionally requires `e2e/parallel-approvals.json`: each approval names the exact build/executable/source binding and at least two distinct concurrent proof runs. Each receipt reference contains its path and SHA-256; the loader reads the actual runner JSON, checks its identity, membership, complete passing outcomes and concurrency. A changed reached input or requested concurrency above the proof demotes the spec to exclusive. No registry or only old name-based approvals means everything runs exclusively. The binding conservatively covers the union of all collected build/harness inputs, including fixture/helper additions and deletions; it is broader than a minimal import graph. Registry edits remain guarded validation inputs but are excluded from their own approval key. Unit `.test.mjs`, `.test.ts`, `.test.tsx` and Markdown files are excluded from that extra source key; application build identity still covers embedded content.

The registry schema is `{ "approvals": { "spec.mjs": { "binding": { "buildKey": "...", "exeSha256": "...", "sourceKey": "..." }, "receipts": ["run-1", "run-2"] } }, "receipts": { "run-1": { "path": "path/to/runner.json", "sha256": "..." } } }`. Missing, malformed, changed, duplicated, serial, failed or incomplete receipts cannot grant approval. The selected concurrent cohort must have been present together in those proof groups; independently proved pools cannot silently be combined. Keep the associated static resource/isolation review with the external evidence; two passing fixtures alone do not prove arbitrary hardware reliability. The current 109-spec pool was approved only after two complete source-bound proof groups passed. Changed bindings or inaccessible external receipts demote it to serial; the recorded 23m49s does not promise that runtime after future changes. Refreshing proof itself has a cost and requires an approved measurement window.

**Generating the approvals registry.** `e2e/parallel-approvals.json` is local to one machine and is not committed (it is in `.gitignore`): it holds machine-specific receipt paths and approvals tied to one exact build. Without it, or with one that is out of date, the runner runs every spec one at a time, so a fresh checkout is always safe. To create it:

1. Build the app (`npm run build:app`) and confirm the specs you want to pool are listed in `parallelSafe` in `e2e/spec-classification.json` (`node e2e/classify-specs.mjs --check`).
2. Get two complete passing proof runs of that pool from the same build and source: run `node e2e/run-all.mjs --schedule=pool --concurrency=N` twice (an authorized measurement window; it exits 3 and reports `unapproved-parallel-pool` when assertions pass, which is expected). After each run, copy `target\e2e-last-run.json` to the external evidence folder (outside the repo, for example `E:\misc\Programming\Agents\Implementations\...`) under a name such as `P1-runner.json` and `P2-runner.json`, and compute each file's SHA-256 (`Get-FileHash -Algorithm SHA256`).
3. Write `e2e/parallel-approvals.json` using the schema above: one `receipts` entry per proof run (`path` to the copy in the evidence folder, `sha256` of that exact file), and for each pooled spec an `approvals` entry whose `binding` (`buildKey`, `exeSha256`, `sourceKey`) is copied from the receipts' `approvalBinding` and whose `receipts` lists both receipt ids.
4. Check it: `node e2e/run-all.mjs --list` starts nothing; then `npm run e2e -- --schedule=classified` prints `classified: N parallel-safe` only if every receipt verifies. Any later change to a reached input, the executable, or a missing or altered receipt file drops the affected specs back to one at a time (no error, just slower).

Keep the receipt files, and a copy of the registry, in the external evidence folder: the registry only points at them, and the registry itself is not in git.
Explicit `--schedule=pool --concurrency=N` remains available for authorized diagnostics. With N greater than one it bypasses exclusive classifications, reports `unapproved-parallel-pool`, and exits 3 when assertions otherwise pass. Such a source-valid, all-passing diagnostic group can support a separately reviewed approval; it is never a full-regression acceptance pass itself. A serial pool remains valid. `--list` starts nothing; explicit classified preview is conservative before runtime identity and approvals are checked.

*Profiling*: `VAULTSPEND_E2E_PHASES=1` prints launch phases and session close, plus `[efficiency-stage]` JSON for the M5 matrix's fixture, startup, navigation, screen entry, inspection and cleanup. These are awaited wall times including any nested IPC; inspection includes settling, Axe, geometry/semantic checks and screenshots, not pure JavaScript assertion CPU. Nested/root timings must not be added as independent costs. `returned`/`threw` records operation completion, not a test verdict: queued accessibility failures still fail the spec's original final assertion. Other specs do not gain complete stage attribution from this targeted instrumentation.

## Running the full suite

```
node e2e/run-all.mjs                 # Windows: every spec, four at once, each on a hidden desktop (about 16 minutes)
node e2e/run-all.mjs --desktops=1    # the same, one at a time (about 55 minutes)
node e2e/run-all.mjs --skip-real-desktop   # leave out the specs that need your screen
node e2e/run-all.mjs --concurrency=1  # one at a time on the real desktop, to watch a failing spec
node e2e/run-all.mjs --concurrency=8  # classified schedule on the real desktop; higher than a spec's proof demotes it to exclusive
node e2e/run-all.mjs --concurrency=1 --retry-failed   # also re-run each failed spec once, alone, after the rest (see below)
```

On Windows a run that asks for no other mode uses four desktops, including a run of picked specs. Each worker has a Windows desktop of its own, so specs that need keyboard focus or the pointer do not disturb each other. The desktops are hidden: nothing appears on screen, and your mouse and keyboard do not reach them. `--desktops=N` (1 to 8) changes the number. Specs that need the real desktop (those that import `lib/focusWindow.mjs`, today only 307) run afterwards, one at a time, so leave the PC alone at the end of the run. Add `--skip-real-desktop` to leave those out, so the run never takes your mouse or keyboard; they are listed as NOT RUN. The unit test for that window (`lib/focusWindow.test.mjs`) is skipped unless `VAULTSPEND_FOCUS_WINDOW_TESTS=1` is set, because it takes focus on your screen; the hosted gate sets it. A desktops run keeps the same lock and build checks and does not update the recorded spec durations. Rerun a failure alone with `--spec=`. The code is `lib/desktops.mjs`, `lib/desktopWorker.mjs` and `lib/desktop-launcher.ps1`.

`--concurrency`, `--schedule`, `--shard` and `--retry-failed` run specs on the real desktop instead, as does any run off Windows; they cannot be combined with `--desktops`. The hosted gate uses them.

`--retry-failed[=N]` exists because one intermittent failure in one of ~255 specs fails a whole hosted release gate. It is off by default, so a local run shows every failure, and the hosted full gate turns it on. It needs `--concurrency=1`, so a retried pass can never count toward the parallel-safety proof. After the run, each failed spec is run once more, alone. A spec that then passes counts as passed, but the run prints `FLAKY` with the spec's first failure in full, and `target/e2e-last-run.json` keeps both attempts (`attempts`, `flaky`). A flaky pass is an intermittent failure on this build to investigate, not a clean pass. A spec that fails again stays failed. If more than N (default 3) specs fail, nothing is retried, because that many failures is not an isolated flake.

Where retry evidence lives, and for how long:
- **Shard record** (`target/e2e-last-run.json`, uploaded by each sharded-gate shard as the `shard-evidence-<n>-attempt-<run attempt>` artifact, kept 14 days by `retention-days` in `windows-desktop-gate-sharded.yml`): every executed spec has its own exit code, duration and full output. A retried spec also has `attempts`, listing each attempt's `code`, `durationMs` and full `output` in order, so a spec that failed and then passed keeps its failed first attempt (`flaky: true`). A spec that failed twice keeps both (`flaky: false`). If the retry could not start, `attempts` holds the first failure alone.
- **Aggregate** (`sharded-gate-summary-<run attempt>`, also 14 days): lists retries apart from failures. A retry entry records the first and final exit codes and whether it passed on retry; a spec that failed its retry is also listed under failures. The gate-wide retry budget is not relaxed. The summary does not copy the output or durations; those stay in the shard record.
- **Job log**: the run prints `FLAKY` with each first failure in full. How long a log is kept is GitHub's repository setting; the workflow does not set it. After the 14 days the shard record is gone, so keep a failing run's evidence elsewhere if it is needed longer.

A spec that runs longer than 60 seconds is killed as hung. A much slower machine (the hosted Windows CI
runner) can raise that ceiling with `VAULTSPEND_E2E_SPEC_TIMEOUT_MS` (a whole number of milliseconds from
60000 to 600000; anything else is refused). The hosted release gate sets it to 180000.

`VAULTSPEND_E2E_TIMEOUT_SCALE` (a number above 1, for example `3`) stretches every `waitUntil` and `waitFor*` timeout in the specs by that factor, because their waits are sized for a developer machine (protection setup takes about 10 s locally and 15-60 s on a hosted runner). It is unset by default; the hosted release gate sets it to 3.

SQLite files and driver ports are isolated, but desktop foreground, pointer, keyboard and clipboard are shared. They require exclusive scheduling even when databases do not overlap. Historical results below do not approve the current dependency closure or change the hosted serial gate. An earlier 52-spec benchmark measured 304.5s
sequential, 86.7s at concurrency 4, and 50.9s at concurrency 8. The suite
has grown since then; the default is 6 because later measurements found
little additional gain at 8 and signs of resource contention. On 2026-10-01
(149 specs, 16 threads) six full runs at 6 and at 3 were equally clean once
`reclaimWindowFocus` stopped shrinking windows to 800x600 (see below), so 6
stays. A covered window was measured to keep full timer speed and stay
`visible`: background throttling is not a cause here.

## Faster feedback during development

For a focused change, preview verification against the last validated commit.
Run the selected unit checks and use desktop E2E when the change reaches
behavior that needs the compiled app:

```
npm run verify:targeted -- --since=<validated-ref> --plan
npm test -- <test-path>
npm run e2e:smoke
npm run e2e -- --spec=75,77
npm run e2e -- --spec=budget_rollover,month_review
npm run e2e -- --list
```

`--spec` accepts comma-separated feature numbers, case-insensitive filename
fragments, or `smoke`. Every selector must match at least one spec; a typo
fails immediately instead of silently skipping coverage. `--list` previews
the selection without starting any drivers. The runner prints the five
slowest specs after each run and records successful durations to schedule
longer specs first on later runs.

Use `npm run build:app` before local desktop E2E to verify or build the app.
For a stable batch with material changes to shared UI, persistence, or the
E2E harness, propose the applicable regression coverage and estimated duration
under `AGENTS.md`. Start a full or long run after the owner approves that
scope. The scheduled release gate still requires its full coverage.

If a spec ever *does* fail only when run concurrently (never in isolation),
that's worth fixing properly, not a race to paper over — re-run it alone (or
at `--concurrency=1`) first to confirm it's not simply a flaky assertion,
then look for accidental shared state (a hardcoded port, a fixed temp path,
anything read from the real AppData folder instead of `VAULTSPEND_DB_DIR`).
Shared state has not been the cause so far; the causes below have been.

## Failures that only happen in parallel runs

Every one of these passed alone and failed only under load. Each was
reproduced on demand and fixed at its cause, not retried away.

- **Another spec's window takes OS focus.** A launching window takes
  foreground, so `document.hasFocus()` flips to false in the others. Call
  `reclaimWindowFocus(browser)` before keyboard input or a focus-sensitive
  check. Also do not let a spec's own outcome depend on the window keeping
  focus: `feature121` turns on "Lock when the window loses focus", so the app
  correctly locks the profile when another window steals focus, and the spec
  unlocks and retries when (and only when) the lock screen is what stopped it.
  Focus can also go and come back in the middle of a step, which closes any
  open menu (they close on blur) and drops hover and key events. Use the
  harness helpers rather than clicking a trigger and then its option:
  `chooseMenuOption` / `menuOptionLabels` for a MenuSelect, `pickFromMenu`
  for any other dropdown, and `withFocusRetry` around anything else
  focus-sensitive (a hover readout, keys on a focused chart). They retry only
  when the window really lost focus during the step.
- **Reclaiming focus shrank the window.** `reclaimWindowFocus` maximizes and
  then restores the size, but resizing a maximized window only un-maximizes
  it, back to the app's 800x600 default. Every spec that had set a larger
  window and then reclaimed focus silently switched to the narrow layout
  (missing columns, moved controls), which failed whichever check came next.
  It now sets the size again until it holds (`e2e/harness.test.mjs`), and it
  restores the size the spec last asked for (the harness records every
  `setWindowSize`), not whatever size the window reports.
- **Counting IPC as loads.** Tauri sends every command as a fetch to
  `ipc.localhost`, so `performance.getEntriesByType("resource")` grows
  whenever a background command runs; leave those out when checking that
  something loaded nothing (`feature128`).
- **Reading once.** The app loads its data after its shell appears. A spec
  that clicks and then reads the page once sees the empty state when the
  machine is busy. Wait for the state you assert on and give the wait a
  message that reports what the window looked like: `waitUntilOrDiagnose` in
  `harness.mjs` (features 24, 42, 95, 121, 101 use it). Never assert on a
  single read.
- **Views wait for the first load.** Until the profile's data has arrived, a
  view shows a loading placeholder (`[data-data-loading]`) instead of its
  content, so the sidebar can be up while the Dashboard's stat cards do not
  exist yet. `launchApp` waits for that load before it returns; pass
  `waitForData: false` only to watch the loading itself (feature157), and call
  `waitForDataLoaded(browser)` after reaching the app through the profile
  selector or an unlock.
- **Fixtures the app is right to change.** `feature127` pinned a dashboard
  widget for an investment account that did not exist, and the app is meant
  to drop such pins once its data loads, so the layout it read back depended
  on timing. A fixture must describe a state the app keeps.
- **A dropped IPC request switches Tauri to postMessage.** Tauri sends each command as a fetch to
  ipc.localhost, and the first one that fails switches the page to `window.ipc.postMessage` for
  good (tauri's `scripts/ipc-protocol.js`). Specs answer the native file picker by wrapping
  `window.fetch` (`invoke`, `__TAURI_INTERNALS__` and `window.ipc` are all read-only), so after the
  switch the real picker opened, nobody answered it, and `feature162` hung silently until the
  runner killed it at 60 s. Use `stubFilePicker(browser, files)` from `harness.mjs`: it retries a
  failed IPC fetch before Tauri sees the failure, and fails at once if the page had already
  switched. `feature119`'s save-dialog stub retries the same way.
- **Launch failures before any page loads.** In roughly 1 launch in 100 under
  load the driver layer either creates a session whose first navigation never
  returns, or reports "invalid session id" as soon as it starts. Nothing of the
  spec has run at that point, and the app started directly is fine (180
  launches, no exits). `launchApp` gives the launch 15 seconds to load a
  page, kills that attempt's process tree, and tries once more. A retry
  prints `[harness] launch retry` and `run-all.mjs` totals them, so a run that
  needed one says so.

- **A command the driver never answers.** Twice in Task 16's full runs a
  WebDriver command got no answer at all: once while `launchApp` was
  dismissing the first-launch dialogs (feature106), once in the middle of
  feature163. Neither recurred in 48 stressed runs each. With WebdriverIO's
  defaults (120 s, then three more tries) such a spec sat silent until the
  runner killed it at 60 s. The harness now gives every command 25 s and no
  silent repeat (`DRIVER_REQUEST_OPTIONS`), so a hang fails with "Request
  timed out ... when running <command>" and the spec's stack. A hang inside
  `launchApp`, before any step of the spec, is retried like the launch
  failures below and counted the same way.

To reproduce a load-dependent failure and to show a fix works, use
`e2e/stress.mjs`:

```
node e2e/stress.mjs e2e/feature121_auto_lock_settings.mjs 8 6 12   # 8 rounds, 6 copies at once, 12 CPU hogs
```

It reports the pass rate and each distinct failure, and saves the full output
of failing runs (`STRESS_OUT`, default the temp folder). A fix should turn a
measured failure rate into zero, not just pass once.


### Mobile HTTPS public-asset foundation

`feature166_mobile_https_assets.mjs` exercises the compiled Tauri listener, Windows protected identity, static-asset boundaries, restart and actual desktop Quit. The debug-only fixture binds loopback in the harness's disposable data directory; it never enables a LAN listener or installs a certificate. Its Node HTTPS client uses an explicit per-client test CA, with certificate and hostname checks enabled. Production financial APIs/pairing are separate later specs. Tauri builds now embed `dist-mobile` as well as the desktop frontend: `npm run build` generates both, and the CLI before-build hook invokes it. On a fresh checkout, build frontend assets before direct `cargo test`/`cargo clippy`.


### Mobile browser acceptance

After the fresh debug Tauri CLI build, run `npm run mobile:acceptance:e2e` for native Chromium/Firefox/WebKit synthetic HTTP UI/storage checks and `npm run mobile:tls:e2e` for the production HTTPS viewer directly in Firefox. Install the pinned binaries with `npx playwright install chromium firefox webkit`. The trusted Firefox helper modifies only a checked disposable NSS profile with a public root; Windows trust is never changed, and certificate-error bypass remains off. This requires Python, Windows NSS/browser binaries and the existing `target/debug/init_db.exe`/compiled app/WebDriver prerequisites. Browser scripts are separate from full native `npm run e2e`; do not combine their counts or infer physical phone results. The external phone worksheet includes iPhone/Android normal/home-screen, cold restart/days-offline, trust removal/renewal and network changes.

Guided local setup spec 173 checks the compiled desktop guide in six palette/mode combinations with Axe, and a certificate-only HTTP bootstrap bound strictly to loopback through a debug fixture guarded by VAULTSPEND_DB_DIR. Three installed browser engines check the real instruction page, certificate verification acknowledgement and 360px containment. Public PEM/profile downloads, route/method/Origin isolation and cancellation are asserted. No LAN opt-in, CA installation, browser TLS-error bypass or actual-phone acceptance. The fixture command is absent from release.
Driver paths resolve from `CARGO_HOME/bin`, or the current user home `.cargo/bin` when unset. Install both drivers there on developer machines and CI runners. Release publishing workflows use manual dispatch only; fixes require a new tag pointing to the corrected commit.

Windows-only recovery is a diagnostic only: dispatch `release-windows.yml` from a workflow branch with an existing tag, `recovery=true`, `diagnostic_only=true` and its expected `source_sha` (the workflow refuses recovery without `diagnostic_only`). The runner checks out that tag, verifies its SHA and version, and repairs only a legacy hardcoded E2E driver directory. The gate runs; nothing is packaged, signed or published, and application code and the tag stay unchanged. Offline workflow checks: `python tools/test_release_workflow.py`.

The Windows release workflow pins `windows-2022` and runs a compiled smoke preflight before the full desktop suite. For runner diagnostics, also set `diagnostic_only=true`: it checks out the exact `source_sha` to test an unpublished automation fix, retains the SHA/version and build/test gates, but skips installer publication, build provenance and protected signing. Diagnostics require recovery mode and a workflow branch; normal releases still check out their immutable tag. A successful diagnostic run is not a signed release or an installation acceptance pass. Changing the pinned image requires a fresh diagnostic run; a failed session preflight must never be worked around by skipping the full release gate.

The hosted Windows full gate runs with `--concurrency=1`: focus/blur and protected-profile flows share the OS foreground window even though their databases and driver ports are isolated. Local concurrency remains configurable. The workflow installs two independent Edge drivers: Tauri's driver matches the WebView2 Runtime in `cargo/bin`; `MSEDGEDRIVER` points to a separate driver matching the installed Microsoft Edge browser for feature172. A runtime-matched driver cannot drive a differently versioned Edge browser.

Ask the Vault retirement specs (M5): `feature304` (question to result), `feature305_screens_<style>_<theme>_<width>` (the compiled-screen matrix: three styles, light and dark, 720/960/1280 px, with Axe, geometry, announcements and screenshots; sharded so each fits the 60-second spec ceiling, with the shared engine in `lib/retirementScreenMatrix.mjs`; `feature305_screens_keyboard_and_error` covers the keyboard-only walk and the error card), and `feature306` (in-app writes through the debug build's `window.__vaultspendDebug.invoke`, profile switching, privacy audit). `feature307` takes OS foreground with a second window (a small form it opens itself through `lib/focusWindow.mjs` and closes by its exact process id; it never opens or kills Notepad or any window it did not create) to produce a real blur and focus, and needs an unlocked desktop. The default classified scheduler keeps it exclusive. An explicit diagnostic pool that overlaps foreground-sensitive work can fail with `REAL OS FOCUS BLOCKED` and disturb neighbouring hover/menu measurements. `VS_M5_SHOTS=<folder>` saves screenshots; `VS_M5_QUICK=1` runs one style and width of the matrix engine directly (debugging only).

`feature308_ask_vault_retirement_boundaries` covers an unusable saved retirement month and the debug bridge's fixture restriction. The bridge is exposed only in debug builds after the native guard verifies the configured disposable `VAULTSPEND_DB_DIR`, config location and active database. It rechecks that guard on each call and allows only `set_investment_plan`, `set_profile_ui_state`, `get_transaction_context`, `get_ask_vault_retirement_accounts` and `get_ask_vault_retirement_context`. Writes go through the production invoke/notification wrapper. An adopted database outside that fixture root must be denied; the release frontend must contain neither the bridge nor its guard invocation. Keep this proof on disposable profiles.

`feature309_ask_vault_retirement_refusal_recovery` asks a real question that the app refuses because the result cannot be shown exactly, checks the "A few details need attention" wording (no balance shown), then uses Change the details to reopen the choices (account, extra amount, cadence, retirement month) and recomputes each revised result independently. `feature310_ask_vault_retirement_refusal_lifecycle` checks that the refused card and the choices it reopens retire when the data changes, when the profile changes and when a late reply arrives, and that the whole refusal-and-recovery flow stays local, read-only and unrecorded (it lists every request the page makes and every native command it invokes). Both are exclusive-access specs; the screen matrix (`feature305_*`) also covers the refusal card in every style, theme and width.

The hosted workflow refreshes Evergreen WebView2 using an Authenticode-verified Microsoft installer before matching Tauri's driver. Its test build remains `--debug`, retaining the guarded crash/race fixtures, with `CARGO_PROFILE_DEV_OPT_LEVEL=1` so unoptimized crypto does not dominate the hosted CPU. No crypto parameters, assertions or test deadlines change. Tests on this runtime do not establish compatibility with the older WebView2 131 image.

Tauri sessions explicitly use classic WebDriver (`wdio:enforceWebDriverClassic`). Automatic BiDi negotiation can fail through the Tauri/WebView2 proxy with `session.subscribe: invalid session id` before a spec reaches the app. This changes only the automation protocol; the compiled app and its assertions remain the same.

Modern WebView2 also refuses the automation debugging connection on elevated hosts. Hosted smoke and full gates use a pinned, checksum-verified portable gsudo to run at medium integrity, following [Tauri's CI](https://github.com/tauri-apps/tauri/blob/dev/.github/workflows/test-api-e2e.yml). `tools/run-hosted-desktop-tests.ps1` verifies the actual medium-integrity SID before running the suite and forwards its exit code. Access grants apply only to the current ephemeral runner user on the checkout and runner temporary directory; host settings and production app permissions are unchanged.
