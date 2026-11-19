## Context

macOS first (Apple Silicon and Intel) is the owner's explicit choice. Minimum supported system proposed here: macOS 13.5. Product version remains unchanged until a release is implemented and qualified.

Current source anchors:
- `server/index.ts:41-59`: cwd-relative `.codex-design/projects`, `dist`, fixed loopback port5174.
- `src/ui/services/local-api.ts:61-70` and `server/router.ts:1-14,100-109`: HTTP-specific client/router and Host/Origin checks.
- `src/application/project-service.ts:48-69`: interrupted runs become failures on reopen, never automatically rerun; `256-267` distinguishes cancellation from an already committed revision.
- `src/adapters/providers/cli-transport.ts:29-55`: argument-based processes and descendant-group cleanup; `claude-runtime.ts:9-20`: PATH/HOME/USER/LOGNAME identity needs.
- `src/adapters/providers/secret-store.ts:12-40`: current plaintext local fallback with private permissions, not Keychain.
- `src/App.vue:456-475`, `src/adapters/export/bundle.ts:78-85`: export data currently materialized as strings/base64 and browser downloads.
- `src/domain/validation-utils.ts:3-7`, `docs/qa-final.md`: safety ceilings and repeated batch validation; no measured desktop responsiveness evidence.

## Goals / Non-Goals

Goals: install/open without developer tooling, responsive native window, reliable optional provider accounts, safe existing-data transition, testable performance. Preserve the authoritative TypeScript DesignDocument and application behavior.

Non-goals: rewriting the engine in Rust, improving model inference latency/quality, shipping provider CLIs, Windows/Linux/mobile, Mac App Store, automatic updater, cloud sync, importing secret/session stores, arbitrary plugins or new raster features. The browser workflow remains supported. These documents do not change working production contracts yet.

## Decisions

### 1. Tauri 2 shell with bundled Node engine

Recommend Tauri2 with existing Vue/Vite assets in the native macOS WebView, a small Rust host and one long-lived Node child. Compile backend TypeScript to packaged ESM and bundle a pinned supported Node24 runtime plus required runtime dependencies. No TSX/npm/dev server is invoked on user machines. Tauri's official sidecar guide supports bundled runtimes, but that does not prove this engine's packaging/signing compatibility; phase1 must verify it. Resolve resources from the signed app bundle, never cwd. License/runtime security updates are release responsibilities.

| Option | Benefit for Pudly | Trade-off | Decision |
|---|---|---|---|
| Tauri2 + bundled Node | Reuse Vue and verified TypeScript engine; native window/system WebView | Rust/Node lifecycle and IPC; Node contributes size/RAM; WebView differences | Recommended, contingent on feasibility/performance gates |
| Electron | Direct Node integration and consistent bundled Chromium | Bundled browser/runtime footprint; still needs secure IPC and profiling | Documented fallback only after comparative evidence and revised specs |
| Tauri + full Rust engine | Could remove Node eventually | Duplicates/reimplements validated semantic engine; high correctness risk | Excluded first release |
| Installable web/PWA wrapper | Lowest packaging effort | Does not independently provide existing local CLI/filesystem backend | Does not satisfy standalone requirement |

Tauri uses the operating-system WebView; Electron embeds Chromium/Node. A smaller renderer footprint is an architectural expectation, not an established Pudly speed result. Do not promise a tiny installer with bundled Node, or faster remote inference. Sources: [Tauri architecture](https://v2.tauri.app/concept/architecture/), [Node sidecar](https://v2.tauri.app/learn/sidecar-nodejs/), [Electron process model](https://www.electronjs.org/docs/latest/tutorial/process-model).

### 2. Native command boundary, not a localhost website

Use a transport-neutral application gateway around existing ProjectService and provider APIs. Web mode retains validated HTTP routing; desktop uses typed Rust commands and private stdio JSONL to its owned Node engine. Rust owns startup, appData, capabilities, dialogs and Keychain. Browser-facing commands are product operations only; never expose a shell, generic file read/write, proxy URL or arbitrary executable command. Domain code imports no Tauri/Rust/browser/process APIs.

Protocol v1: handshake with supported versions/capabilities and explicit data/resource paths; request IDs, method allowlist and strict parameter schemas; typed success/error responses; cancellation and generation event sequencing bound to run/document/revision; deadlines, bounded queues, and duplicate-mutation rejection. Stdout is protocol-only, stderr sanitized; reject mismatches before writes. Control frames are bounded to8MiB including framing overhead, product command payloads retain their existing limits, with max16 pending commands and at most one active generation per project. Batches retain current stricter domain bounds. Stored envelopes currently allow64MiB (`local-files.ts:62-69`) even though individual documents are limited to5MiB. Transfer large project/history results in correlated chunks of at most1MiB with sequence/length/digest checks and total bounds matching valid existing envelopes; do not truncate histories or silently lower supported storage limits. Cancelled/interrupted transfers publish no partial project into UI state. Test a valid history-bearing envelope above8MiB, truncated/reordered chunks and concurrent project switching.

Large exports: Node produces the existing artifact/fidelity result into an engine-owned private temporary file. Rust obtains only an opaque artifact handle and safe metadata, asks for a native destination, copies atomically and removes temporary artifacts. The UI cannot supply engine file paths; Rust validates handle ownership/size. Do not send ZIP base64 through multiple whole-document IPC copies. This changes transport, not native file schema or exporter fidelity. Tests compare web/native application results and cancellation/commit linearization.

CSP and Tauri capabilities limit privileged commands to bundled local main-window content. External provider login/help links open via an approved browser opener, never privileged in-app navigation. No desktop HTTP listener, autostart, tray process or remote content. No generic shell permission granted to the WebView. Sources: [capabilities](https://v2.tauri.app/security/capabilities/), [external binaries](https://v2.tauri.app/develop/sidecar/).

### 3. Stable data, explicit import and native credentials

Use fixed identifier `io.github.shakamanaka.pudly`, resolving application data with the OS API (expected macOS Application Support location). Persist project library/envelopes/history/run records below that root and caches separately; never write inside the app bundle. Keep legacy browser mode `.codex-design/`, preference and configuration controls compatible. Same-store lock spans import and writes; incompatible data-version downgrade opens recovery/read-only rather than mutating unknown schemas.

Legacy import is deliberately **projects/history only**, not a whole-store migration. User selects a known checkout's `.codex-design/projects` directory and reviews a manifest. Support current-format `<project-id>.json` envelopes plus the optional `current` ID pointer under the selected store, including the same format in earlier checkout stores. Unsupported older schemas/layouts are reported and left untouched; no format conversion is part of import. Validate every envelope and history, disallow symlink escape, compare IDs/content, stage atomic copies and preserve source. Restore the legacy active selection only if that valid project was imported and no destination active selection would be overwritten. Import status explains that provider settings/credentials, sessions, raw runs, recovery trash and recordings remain at the source; configure connections anew. Do not claim those categories were migrated. Keep a resumable manifest for interrupted import, without secrets. Imported destination bytes/IDs/history must match validated source; preserve original saved timestamps in library summaries.

Use a desktop SecretStore adapter backed by Keychain through a private Rust-to-engine credential channel. Provider secret values never enter persisted metadata or public command results; the initial credential form is transient and cleared after submit. Existing CLI subscription login stays in provider-owned stores. Keychain authorization failures have no plaintext fallback. Keep owner-only permissions for other app files and redact support logs. Stable identifier and signed identities are release-critical: changing them can break data/Keychain continuity.

### 4. GUI provider discovery and lifecycle

Discover documented paths, including standard Apple Silicon/Intel Homebrew and common user-local installs; also allow a native executable picker. Canonicalize/validate the selected executable, display its version and preserve existing no-shell launch/argument behavior. Do not source `.zshrc`, interpolate shell commands, scan credential files or confuse Pudly's bundled runtime with an installed provider CLI. Preserve required HOME/USER/LOGNAME and explicitly supported provider-config environment. If a CLI wrapper needs Node, validate its prerequisites; a bundled-runtime PATH may be used only after compatibility testing. Account/model verification remains explicit; no provider discovery should perform billed inference.

A Rust lifecycle state machine owns starting/ready/unavailable/stopping; one Node engine per app instance. Closing the only window keeps the normal macOS application alive but cancels active generation with confirmation; reopening recreates the window without another engine. Cmd-Q confirms active runs, prevents new mutations, cancels owned children and waits for committed writes. Bound graceful shutdown to5seconds, then terminate owned process groups; never kill by executable name or unrelated PID. On next launch reconcile interrupted runs using current non-replay semantics. Handle crash, sleep/wake and stale responses without duplicate requests. Automatic restart may restore local editing only; restarting billed inference always needs explicit user action.

### 5. Performance protocol and release gates

Numbers below are **proposed acceptance budgets**, not measurements. Test production packages on a reference M1/8GiB/SSD Mac and a supported Intel i5/8GiB/SSD Mac; record exact machine, OS/WebView/runtime/build, power state and dimensions. If unavailable, that architecture is unqualified, not assumed equivalent.

Fixtures: typical120nodes/onepage/four bounded SVGs; stress1000nodes within current domain limits; library200valid typical projects. Synthetic benchmarks remain separate from real generation acceptance. Thirty cold-process launches with first launch after reboot and thirty warm relaunches; report raw durations and p95 calculation. Cold-process means no Pudly processes; do not claim every run has a flushed OS disk cache. After a60second settle, sample90seconds idle. Sum host, Node and WebView process RSS (document shared-page double counting), excluding external provider descendants only with their separate measurement. Ten project/library opens and at least100 local interactions per fixture; record input-to-render and frame distributions.

| Measure | Release budget |
|---|---|
| Cold-process / warm launch to usable editor with local create/edit controls | p95 <=3s /1.5s |
| Typical / stress project open | p95 <=750ms /2s |
| Typical / stress local edit feedback | p95 <=100ms /250ms |
| Typical pan/scroll frame duration | p95 <=33ms |
| First usable200-project library | p95 <=1s |
| Idle app process-tree RSS / CPU | <=400MiB /mean<=2% of one logical core |
| Typical native/Vue export preparation, dialog excluded | p95<=2s; report stress result and peak memory |
| Installed app per architecture | <=250MiB; report compressed DMG size |

Provider latency, OS prompts and first-run initialization measured independently. No startup catalog network wait. Current `local-files.ts:83-112` deserializes every envelope for summaries, so introduce a desktop summary index atomically maintained after saves/import/removes. Index records include ID/name/revision/node count/timestamp and source fingerprint; they do not replace authoritative envelopes. On missing/stale/corrupt index, show a usable recovering library and rebuild with bounded background work, lazily validating projects on open; unknown entries must not appear falsely verified. Benchmark both valid-index and recovery startup against the200-project gate. Preserve byte-for-byte project files during index rebuild. Keep at most3 concurrent lazy previews; coalesce invalidated previews/polling and stop unused work. Profile validation/serialization before changing any atomicity guarantee; do not rewrite Rust merely on intuition. If budgets fail, record bottleneck and revise planning with evidence before claiming completion.

### 6. Distribution and native testing

Publish separate arm64/x86_64 DMGs with signed/notarized/stapled app and properly signed bundled Node/components. Developer ID identity/notarization credentials belong only to release secret management. Stable identifier, architectural compatibility, checksum/license/SBOM and secret-content checks gate release. Signing prerequisites missing means only a labelled development build, not instructions to bypass Gatekeeper. Manual updates replace app files, preserving data; no automatic update check or updater plugin in scope. Sources: [macOS signing](https://v2.tauri.app/distribute/sign/macos/).

Keep current fast Vitest/Playwright browser regressions. For real macOS WebView testing use the currently documented `@wdio/tauri-service` embedded WebDriver option with test-only instrumentation; direct tauri-driver does not supply a native macOS WebView driver. Assert instrumentation/listeners absent in production artifacts. Run separate native E2E on both architectures and uninstrumented signed-release Finder/install/quit/reopen smoke; browser mocks do not count. Include a user-authorized real Codex generation in native app and verify committed output visually, never process exit alone; no automatic paid run in default CI. Sources: [Tauri native WebDriver](https://v2.tauri.app/develop/tests/webdriver/).

## Risks / Trade-offs

- Dual runtime increases footprint/IPC complexity → bundled-runtime feasibility gate and measured budgets, no rewrite of verified engine.
- WKWebView rendering differs from Chromium → native layout/keyboard/vector/export acceptance and selected macOS versions.
- Signing/keychain identity or distribution costs unavailable → gate stable release explicitly, no signing material in Git.
- Finder account discovery fails → exact CLI path/identity tests, clear prerequisites and offline editing.
- Import can conflict or include private material → user-selected project-only copy, validation/non-overwrite/idempotence and explicit exclusions.
- A child crash during commit may leave UI uncertain → durable reload before writes; never replay mutation or generation blindly.

## Migration Plan

1. Prototype the packaged runtime and bounded bridge first; record size/startup and both-architecture feasibility before UI adoption.
2. Introduce desktop adapters without changing domain semantics or browser mode.
3. Verify private appData/Keychain and opt-in legacy projects-only import using copied fixtures; never experiment on the user's actual store.
4. Complete offline/integration/native/mutation and performance gates, then a separately authorized live generation.
5. Build signed releases and perform clean-install/upgrade/recovery checks; owner publishes only qualified artifacts. Revert binaries using backup-compatible data; refuse unsupported destructive downgrade.

## Open Questions

Signing identity availability, exact supported macOS release matrix above 13.5, and CI access to physical Intel performance hardware remain operational prerequisites. They do not authorize reducing acceptance coverage. Pin supported Tauri2/Node24 toolchain versions during the future feasibility task, reviewing upstream support/security status. Windows/Linux require a separate follow-up proposal.

## Development feasibility prototype

The initial implementation is a separately identified Tauri development app with its own data directory. Its offline acceptance flow is create, add and edit text, quit, reopen the saved revision and save a native export through the OS dialog. The private stdio bridge uses protocol version 1, UUID request correlation, an 8 MiB frame limit and a 1 MiB request body limit. It accepts only explicit editor operations. A single in-flight engine request serializes dispatch, with up to fifteen waiting in the host queue. The engine handshake has a 45-second limit from native process entry and requests have a separate 10-second deadline after readiness. Failed startup leaves queued operations unsent. Oversized results yield a safe error. The prototype export dialog receives a bounded artifact through IPC. Complete history above 8 MiB and the opaque export handle remain part of the production protocol. Provider and generation controls are disabled for feasibility. Evidence must distinguish physical Intel execution, Rosetta and cross-compilation.
