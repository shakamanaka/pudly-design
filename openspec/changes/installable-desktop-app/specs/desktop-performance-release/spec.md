## Purpose
Define measured responsiveness and trustworthy macOS distribution gates instead of assuming desktop packaging guarantees speed.

## ADDED Requirements

### Requirement: Measured local responsiveness
The release SHALL meet the performance protocol in design.md on both architecture reference machines: p95 usable-editor startup within 3 seconds cold-process and 1.5 seconds warm; p95 project open within 750 milliseconds for the typical fixture; p95 local edit feedback within 100 milliseconds and pan/scroll frames within 33 milliseconds for that fixture. Idle application-tree RSS SHALL stay within 400 MiB and mean idle CPU within 2 percent of one core. Provider wait, first Gatekeeper/Keychain prompts and external CLI subprocesses SHALL be measured separately and never hidden in claims about AI speed.
#### Scenario: Release benchmark
- **WHEN** the packaged release completes the prescribed repeated reference-machine runs
- **THEN** distributions, versions, fixtures, cache conditions and p95/RSS/CPU results are retained and every missed budget blocks a performance-ready claim.

### Requirement: Bounded large-library behavior
Startup SHALL not deserialize every saved design or wait for a full provider catalog. With 200 projects and the 1000-node stress fixture, library first usable view SHALL reach p95 within 1 second, stress project open within 2 seconds and local edit feedback within 250 milliseconds. Preview generation SHALL be bounded, cancellable and loaded on demand. Installed app size SHALL not exceed 250 MiB per architecture; installer size SHALL be reported without unsupported tiny-app claims.
#### Scenario: Missing or stale library index
- **WHEN** summary metadata is absent, corrupt or out of date for a200-project store
- **THEN** a usable recovering library appears within the same budget, summaries rebuild with bounded background work, opening validates the authoritative envelope, and source projects remain unchanged.

#### Scenario: Large library startup
- **WHEN** the app opens a store with 200 projects
- **THEN** the editor/library becomes usable within budget, hidden project previews are not all rendered and obsolete preview work stops when the view closes.

### Requirement: Signed standalone macOS releases
Public stable distributions SHALL provide architecture-labelled DMGs, version/checksums/license notices and signed/notarized/stapled app artifacts, including bundled engine dependencies. Builds SHALL require no local project data or user credentials. Unsigned development builds SHALL be labelled development-only and SHALL not be represented as stable installable releases. Automatic updating is excluded; replacing the app manually SHALL preserve data.
#### Scenario: Download and launch a public installer
- **WHEN** a clean supported Mac opens the downloaded architecture-matching release
- **THEN** installation into Applications and normal Gatekeeper launch succeeds without security-bypass instructions or developer tooling.
#### Scenario: Signing unavailable
- **WHEN** signing/notarization prerequisites are missing
- **THEN** stable publication is blocked and a development artifact is clearly identified, without embedding or committing signing keys.

### Requirement: Native acceptance and mutation evidence
Release qualification SHALL include existing domain/component/browser checks, bridge/storage/provider integration tests, native packaged-window E2E, signed-release installation smoke and focused mutation testing. Chromium Playwright or mocked native calls alone SHALL not establish packaged macOS acceptance. Test automation listeners/plugins SHALL be absent from public production artifacts.
#### Scenario: Installed-app end-to-end flow
- **WHEN** native tests run on each supported architecture
- **THEN** create/edit/undo/reopen/export/import, missing-provider, cancellation, backend failure and Keychain-denial cases pass with independent evidence from the actual WebView/backend.
#### Scenario: Mutated controls
- **WHEN** protocol validation, capability/window checks, revision guard, import overwrite prevention, secret redaction, cancellation cleanup or instance lock is deliberately disabled in disposable tests
- **THEN** the matching behavioral test fails; surviving/unapplied or compilation-only mutants do not count as accepted verification.
