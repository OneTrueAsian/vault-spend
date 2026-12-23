# Maintained compatibility patch

Upstream: tao 0.35.3 from crates.io, checksum
d1c93047acf68669466a34690ac58cca7010bd1b201e1ec86f1fd0a75d3dd4a9. Original license notices are retained.
`src/`, `examples/`, the manifest, licenses and README are copied; packaging files are left out.

Owner approved 10 December 2026. One line changes, in `src/platform_impl/ios/view.rs`,
`configuration_for_connecting_scene_session`:

    -      Retained::as_ptr(&config) as _
    +      Retained::autorelease_return(config) as _

The manifest also gains `[lints]` entries that silence warnings, which Cargo already does for registry
crates but not for a local copy.

Why: the upstream line hands iOS a pointer to the scene configuration and releases the object as the
function returns. A debug build happens to keep it alive; a release build frees it at once, and the
iPhone app crashes at start with `SIGSEGV` in `objc_retain` under
`-[UIApplication _connectUISceneFromFBSScene:transitionContext:]`. The changed code is compiled for iOS
only, so the computer builds are the same as upstream's.

Remove this copy and its `[patch.crates-io]` line when Tauri moves to a tao with the fix (0.38.0 has it).
Before removing it, build the iPhone app in release and check that it starts.
