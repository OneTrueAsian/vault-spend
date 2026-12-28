# Building Vault Spend from source

Vault Spend is a Tauri v2 app: a React + TypeScript frontend (Vite) and a Rust backend. Its database engine is SQLCipher, which is compiled from source together with OpenSSL, so the first build takes several minutes (about 7 on a current Windows PC). After that it is cached in the build folder.

## What you need

- Node.js 22.19.0 or newer (matches `package.json`)
- Rust (stable), through [rustup](https://rustup.rs)

**Windows**
- Visual Studio Build Tools with the "Desktop development with C++" workload, and the WebView2 runtime (already part of Windows 11).
- **Strawberry Perl**: `winget install StrawberryPerl.StrawberryPerl`. OpenSSL's build scripts need a real Windows Perl. Git's bundled Perl does not work, and neither does having no Perl. NASM is not needed.
- **Keep the build folder path short.** OpenSSL's Perl scripts cannot open files whose full path is over 260 characters, and fail with `Can't locate Text/Template.pm` even though the file exists. The repository itself is fine; a very deep worktree folder, or a deep `CARGO_TARGET_DIR`, is not.

**macOS**
- Xcode Command Line Tools: `xcode-select --install`. macOS's own `perl` and `make` are enough.
- For the universal (Intel + Apple Silicon) build: `rustup target add aarch64-apple-darwin x86_64-apple-darwin`.

## Build and test

```bash
npm install
npm run build                         # generate desktop/mobile assets before Rust checks on a fresh checkout
npm test                              # frontend unit tests
npm run access -- cargo-test -- cargo test --workspace -- --test-threads=1
npm run build:app                     # build after Rust tests; embeds frontend assets for WebDriver
```

Start with the [architecture and invariants guide](../Architecture.md) for code ownership and lifecycle contracts. See `AGENTS.md` for which checks to run for which kind of change, and `e2e/README.md` before touching the end-to-end suite. A release build is `npx tauri build`.

For routine changes, preview the affected checks with `npm run verify:targeted -- --since=<validated-ref> --plan`. Remove `--plan` to execute that selection. The command requires an explicit baseline so committed changes are included when the validated ref precedes them.

## Testing notes

- **Windows shell.** Run cargo and `npx tauri build` from PowerShell (or another shell where Strawberry Perl comes first on `PATH`). Git Bash resolves `perl` to Git's own copy, which breaks the OpenSSL build.
- **Build before you drive the app.** The end-to-end specs drive the compiled app, so run `npm run build:app` after any frontend or backend change, then `npm run e2e:smoke` and the affected specs through `npm run e2e -- --spec=...`. The managed build records its inputs and takes exclusive access to the shared executable; it rejects unsupported Cargo target/output overrides. A separate raw Cargo build is not a substitute for a current managed Tauri artifact.
- **Isolated data.** Every spec launches the app with its own throwaway `VAULTSPEND_DB_DIR`; set it yourself when you launch a build for manual testing so it never touches your real profiles.
- **Platforms.** The end-to-end suite uses Windows WebDriver (`tauri-driver` with Edge WebDriver) and runs on Windows only. macOS builds are compiled and unit-tested in CI (`.github/workflows/build-macos-check.yml`), and their behavior is checked by hand on a real Mac; there is no automated macOS UI test.

- **CI pins.** Third-party GitHub Actions are pinned to a commit SHA with the release tag in a comment, and tools installed in CI use an exact version (`cargo-audit`, `tauri-driver`). The Windows jobs that sign and run the desktop specs use `windows-2022`. The `ubuntu-latest` and `macos-latest` images float on purpose: they only run checks and packaging, and a job that breaks on a new image fails visibly and is fixed. To change a pin, do it in its own commit and run the hosted gate before releasing.

## Keeping `target/` small

`target\debug\incremental` only speeds up rebuilding this project's own crates and collects stale copies
over the weeks (it reached 60 GB). Between sessions, not during a build or test run, run
`.\tools\trim-incremental.ps1`: it clears the folder only when it is over 10 GB (`-LimitGB` changes the
limit, `-WhatIf` shows what it would do) and refuses while cargo, rustc, tauri or the app is running.
The next build recreates the cache.

### Keeping the intermediates outside the checkout (optional)

Cargo can keep its intermediate files (`deps`, `build`, `incremental`) in a separate folder while the finished programs stay in `target\debug`, where the build and test tools expect them. Set a short path in your own environment (not in a tracked file, so other checkouts and CI are unaffected):

```
setx CARGO_BUILD_BUILD_DIR E:\BuildCache\VaultSpend
```

Open a new terminal afterwards. The managed build records this setting, so changing it triggers a rebuild. The first build after setting it, and the first build after a clean-up, is slower because Cargo recreates everything. Keep the path short (see above).

Clean it between sessions with `npm run trim:build-cache` (`-- --dry-run` shows what it would do). It takes the same exclusive access as builds, skips (exit 2) while one holds it, and only deletes inside a folder whose top level looks like Cargo's own. It removes incremental sessions unused for 14 days (`--max-age-days=`) and clears the whole cache when it passes 10 GB (`--limit-gb=`). It is not scheduled; run it by hand.
