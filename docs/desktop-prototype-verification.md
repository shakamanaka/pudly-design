# Pudly macOS feasibility prototype

This development build packages the Vue editor and the TypeScript project service in a Tauri window. It has a separate application identifier and saves projects under its own macOS Application Support directory. The web editor keeps its existing storage and transport. The prototype supports offline editing, history and native JSON export.

## Build and prerequisites

The [desktop README](../desktop/README.md) contains the build commands and artifact paths. This verification used an Apple Silicon Mac running macOS 26.3.1, Xcode 26.3 and Rust 1.96.0. Intel code executed on the same Mac through Rosetta.

The build pins Tauri and Tauri CLI to 2.12.6, tauri-build to 2.7.6 and the bundled Node runtime to 24.22.3 with separate SHA-256 checks for arm64 and x64. Cargo dependencies are resolved through `desktop/src-tauri/Cargo.lock`. Tauri, tauri-build, serde, serde_json, base64 and tempfile are dual MIT/Apache-2.0. The native dialog dependency rfd is MIT. Node's upstream bundled license notices are copied into each app with the Pudly license. The Node binaries set the minimum macOS deployment target to 13.5. [Node platform matrix](https://github.com/nodejs/node/blob/v24.22.3/BUILDING.md)

Public release qualification requires physical Apple Silicon and Intel testing, minimum-version coverage and a Developer ID signing and notarization setup. The production bridge must support chunked large histories, opaque export handles and commit-aware shutdown. In the prototype a reply over 8 MiB is rejected and an in-flight edit may already have committed. Use small disposable projects for feasibility checks.

## Smoke evidence

- The Apple Silicon app opened an empty workspace, created a disposable project, added text and edited it from the inspector. Revision 2 and its two undoable entries survived a complete quit and reopening from an app bundle copied outside the checkout.
- The Intel app reopened the same revision under Rosetta. Both WKWebView windows showed the edited text. The native save panel was exercised on both architectures and cancellation was checked on Apple Silicon. Both exported JSON files were byte-identical and the parsed export was equal to the persisted document.
- The copied app bundles ran from unrelated working directories with PATH restricted to macOS system directories. Process inspection confirmed that the running child came from the app bundle and neither the host nor the child listened on a TCP socket. Closing the main window or quitting ended the owned child.
- Both host and Node Mach-O files matched their target architecture, and macOS bundle metadata reported 13.5. Both bundles passed strict verification of their development signatures. The final allocated bundle sizes were 126.45 MiB for Apple Silicon and 129.73 MiB for Intel.

The timing logs measure process entry to the point when the engine's project and capability replies were ready to return to the WebView. Launch Services, first paint and interaction latency are outside this measurement.

| Run | Editor data ready |
| --- | ---: |
| Apple Silicon, initial empty store | 2.486 s |
| Apple Silicon, copied app and saved project | 1.280 s |
| Intel, Rosetta repeat at same location | 1.248 s |
| Intel, Rosetta first launch from a fresh copied bundle with longer startup grace | 19.565 s |
| Apple Silicon, final copied bundle, saved project | 1.217 s |
| Intel, final fresh copied bundle under Rosetta, saved project | 13.597 s |

The first Rosetta attempt with the original 10-second startup limit failed. The prototype now allows up to 45 seconds for the engine handshake. It limits individual commands to 10 seconds after readiness, and a failed startup cannot dispatch queued operations. This measurement establishes feasibility of the development bundle. Physical Intel, macOS 13.5 itself, and release performance targets remain unverified.

The final web gate passed lint, strict TypeScript, build and 380 automated tests. Playwright passed nine offline cases and skipped the live Codex case. Offline verification includes `tests/integration/desktop-prototype.test.ts` for validated mutations, stale revision rejection, relaunch through an aliased entry path and exact native export, plus `tests/ui/desktop-prototype.spec.ts` for correlated replies, no HTTP fallback and save cancellation. Two Rust startup tests cover waiting callers and a late handshake after failure. Raw timings and test exports are in the ignored `.codex-design/desktop-prototype/evidence/` directory.
