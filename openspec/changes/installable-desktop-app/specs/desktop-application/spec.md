## Purpose
Make Pudly installable on macOS while preserving its local-first semantic editing, history and exports.

## ADDED Requirements

### Requirement: Self-contained macOS installation
Pudly SHALL provide separate Apple Silicon and Intel installers for macOS 13.5 or later, opening from Applications/Finder without requiring a source checkout, terminal, user-installed Node/npm/Rust or a local development server. Editor, library, history and exports SHALL work offline without a provider account; generation prerequisites SHALL be disclosed separately.
#### Scenario: Clean machine offline launch
- **WHEN** a user installs the matching build on a supported Mac without developer tools or provider CLIs and opens it offline
- **THEN** a usable editor appears, projects can be created/reopened and exported, and unavailable generation explains its prerequisites.
#### Scenario: Wrong architecture or unsupported OS
- **WHEN** the distribution is incompatible with the machine
- **THEN** installation or launch reports the compatibility issue without changing user data.

### Requirement: Bounded native service bridge
Desktop operations SHALL expose only validated, versioned product commands to the authorized application window, preserve all existing domain/revision/atomicity rules and report unsupported protocol versions safely. Packaged desktop mode SHALL open no HTTP/TCP listener and SHALL reject arbitrary shell commands, filesystem paths, unsupported commands and oversized frames.
#### Scenario: Valid edit and stale edit
- **WHEN** the editor submits a valid edit and a later request with a stale revision through the native bridge
- **THEN** the first changes exactly one revision and the stale edit changes neither document nor history.
#### Scenario: Large valid saved history
- **WHEN** an accepted project envelope with history exceeds a single bridge frame
- **THEN** bounded correlated transfer restores the full valid document/history without truncation, and interrupted or reordered transfers do not publish partial state.

#### Scenario: Untrusted bridge request
- **WHEN** an unauthorized window or malformed, unsupported or oversized request invokes a native operation
- **THEN** the request is rejected without process execution or access outside granted resources.

### Requirement: Deterministic process lifecycle and recovery
Pudly SHALL maintain one writable desktop instance per application data store, cancel active generation on confirmed quit, await atomic writes, stop owned backend/provider descendants and expose actionable recovery when its backend fails. Startup failure SHALL resolve to recovery within ten seconds; restart SHALL not repeat a billed request automatically or accept a late cancelled response.
#### Scenario: Second launch
- **WHEN** another Pudly instance opens the same store
- **THEN** it focuses the existing instance and does not create another writer or backend.
#### Scenario: Quit during generation
- **WHEN** a user confirms quitting during a generation
- **THEN** cancellation stops owned processes, saves completed commits only and reopens with the last valid document.
#### Scenario: Quit after commit linearization
- **WHEN** a generation commit is already durable before cancellation or quit
- **THEN** that revision/history is retained exactly once on reopen, rendering interruption is reported separately, and shutdown does not undo or replay the commit.
#### Scenario: Descendant resists graceful shutdown
- **WHEN** an owned provider child survives the graceful shutdown deadline
- **THEN** owned-process escalation stops it without terminating unrelated processes or corrupting the saved document.
#### Scenario: Closing the last window
- **WHEN** the user closes the last window during generation
- **THEN** confirmed cancellation stops that run while retaining the macOS application, and reopening the window reuses the existing instance/engine.

#### Scenario: Backend crash
- **WHEN** the engine exits unexpectedly
- **THEN** the UI reports recovery, prevents writes until ready, and an explicit restart preserves committed history without replaying generation.

### Requirement: Stable native storage and optional legacy import
Desktop data SHALL reside in the OS application-support location bound to a stable application identifier, independent of working directory or bundle location. An explicit import SHALL copy byte-for-byte only supported current-format legacy project envelopes/history from a user-selected store, preserve IDs/revisions/timestamps and source bytes, report invalid files and collisions, and exclude credentials, CLI sessions, run logs and recordings. No silent search of user directories or automatic credential migration is permitted.
#### Scenario: Upgrade or uninstall
- **WHEN** an app bundle is replaced, moved or removed
- **THEN** existing application data remains; reinstalling the compatible app restores projects without destructive schema migration.
#### Scenario: Import old creations
- **WHEN** the user previews and confirms a selected legacy store
- **THEN** valid non-conflicting projects/history are copied atomically, identical existing records are skipped, conflicting or corrupt records are reported without overwrite, and the source remains unchanged.
#### Scenario: Unsupported old layout
- **WHEN** a selected store contains an unsupported envelope schema or layout
- **THEN** import reports it without converting, deleting or modifying source files, and valid supported records remain independently importable.

#### Scenario: Interrupted import
- **WHEN** import stops before completion
- **THEN** the last successful records remain valid and retry is idempotent without duplicates or credential copying.

### Requirement: Native exports and accessible window behavior
Pudly SHALL use a native destination dialog for exports, retain current native/Vue/Figma fidelity reports, support keyboard traversal and standard macOS window/quit shortcuts, and keep editor controls reachable when resized. Files SHALL be written atomically only to the confirmed destination; overwrite requires explicit confirmation.
#### Scenario: Cancel an export
- **WHEN** the user cancels the destination dialog
- **THEN** no file is created or overwritten and the document remains unchanged.
#### Scenario: Resize and keyboard navigation
- **WHEN** the window is reduced to 1024 by 700 logical pixels and operated by keyboard
- **THEN** prompt, project menu, inspector and canvas scrolling remain usable without clipped essential controls.
