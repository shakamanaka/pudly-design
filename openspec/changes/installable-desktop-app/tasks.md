## 1. Feasibility and boundaries
- [x] 1.1 Pin supported Tauri2/Node24 build versions, dependency licenses and minimum macOS/architecture matrix; record signing and test-machine prerequisites.
- [x] 1.2 Prototype packaged Vue assets plus bundled Node/backend on arm64 and x86_64 without developer tools; measure startup/size and stop for evidence-backed replanning if infeasible.
- [ ] 1.3 Define the typed transport-neutral application gateway, protocol/version/frame/queue limits and web/native parity cases, including chunked complete history above8MiB and interrupted/reordered transfer; update application contracts before source changes.

Feasibility evidence is in `docs/desktop-prototype-verification.md`. Intel prototype evidence is from Rosetta. The physical Intel acceptance and release benchmarks remain in section 4.

## 2. Native host and engine
- [ ] 2.1 Add native window/bootstrap/resource resolution with stable app identity and narrowly scoped capabilities/CSP; retain browser mode.
- [ ] 2.2 Implement bounded private engine IPC, error mapping, run correlation and cancellation, without a desktop HTTP listener.
- [ ] 2.3 Implement engine readiness/recovery, same-store instance lock, macOS close/reopen/quit/sleep behavior and owned-process shutdown; verify interrupted-run non-replay.
- [ ] 2.4 Adapt existing UI services to native commands and validate inspector/history/library/render behavior in WKWebView.

## 3. Storage, accounts and files
- [ ] 3.1 Resolve private application-support/cache paths independently of cwd; verify reinstall/upgrade and unknown-schema downgrade behavior.
- [ ] 3.2 Implement an atomically maintained desktop library-summary index with bounded stale/missing-index recovery and valid-index/recovery200-project tests.
- [ ] 3.3 Implement previewed, idempotent projects/history-only legacy import with active-selection handling, collision/corruption/symlink checks and source preservation; disclose excluded categories.
- [ ] 3.4 Implement desktop Keychain SecretStore and private credential retrieval; test permission denial and no plaintext fallback.
- [ ] 3.5 Implement Finder-compatible CLI discovery/executable selection and account/environment diagnostics without shell startup execution; preserve model/effort/account pinning.
- [ ] 3.6 Implement native export dialogs and bounded opaque-artifact transfer, safe atomic save/overwrite/cancel/cleanup and unchanged export fidelity.
- [ ] 3.7 Add redacted, previewed user-exported diagnostics without automatic collection of prompts/designs/session files.

## 4. Independent verification
- [ ] 4.1 Run existing domain/component/integration/Playwright regressions and transport parity tests; prove no domain framework/runtime imports.
- [ ] 4.2 Run native packaged-window E2E using test-only embedded WebDriver on both architectures, covering install/editor/library/import/export/provider denial and lifecycle failures.
- [ ] 4.3 Run scoped source mutation tests for native protocol/capabilities/revision/import/redaction/cancellation/instance-lock controls; retain killed/survived/unapplied outcomes.
- [ ] 4.4 Execute specified performance protocol on both reference machines; retain raw timings/process-tree memory/CPU/size and resolve all missed budgets before claiming fast acceptance.
- [ ] 4.5 With separate user authorization, record a real native Codex generation, visually review desktop/tablet/mobile output and verify export/reload; offline fixtures alone are not acceptance.

## 5. Qualified distribution
- [ ] 5.1 Build signed/notarized/stapled per-architecture DMGs with checksums/license/SBOM; verify signing secrets/runtime user data and test listeners are absent from artifacts.
- [ ] 5.2 Perform uninstrumented signed-download Finder install/launch/manual-upgrade/quit/reopen smoke, keyboard/accessibility checks and source-only build reproducibility checks.
- [ ] 5.3 Reconcile scenario-to-test evidence and owner-reviewed release notes/support requirements; keep Windows/Linux/updater separate and publish only after owner instruction.
