## Purpose
Connect optional existing provider accounts reliably from a Finder-launched app without exposing credentials or requiring generation for basic editing.

## ADDED Requirements

### Requirement: Honest provider prerequisite discovery
Pudly SHALL discover supported installed CLIs without relying on an interactive shell profile, allow explicit executable selection and show availability/session status distinctly. No CLI SHALL be silently installed or bundled as part of this first scope. Existing Codex/Claude adapters, including their API-key modes, SHALL retain their CLI prerequisites; MiniMax direct API mode SHALL remain available without a CLI. Missing providers SHALL not block the editor or cause account/model fallback.
#### Scenario: Finder with minimal PATH
- **WHEN** an installed supported CLI is in a documented supported location but absent from Finder PATH
- **THEN** discovery or explicit executable selection allows verification using the same local account context without sourcing shell startup files.
#### Scenario: No CLIs installed
- **WHEN** Codex and Claude are absent
- **THEN** their connections explain the missing CLI; offline editing and configured direct MiniMax generation remain available.

### Requirement: Credential isolation and Keychain storage
API credentials added in desktop mode SHALL be stored in macOS Keychain under the stable app identity, never in project JSON, logs, exports, package assets or plaintext fallback files. Existing CLI subscription sessions SHALL be reused through the CLI without copying their tokens into Pudly. Keychain denial/unavailability SHALL disable affected connection operations with a recoverable error, while leaving editor access intact.
#### Scenario: Store and use an API key
- **WHEN** the user adds and verifies a credential
- **THEN** only the chosen provider receives it, persisted connection metadata contains a reference without the value and public UI responses do not return it.
#### Scenario: Keychain access denied
- **WHEN** macOS denies credential access
- **THEN** the connection reports the denial without plaintext fallback, silent account switching or loss of projects.

### Requirement: Explicit verification and bounded provider operations
Generation SHALL preserve pinned provider/model/effort, existing deadlines/output bounds and cancellation semantics. Account discovery/catalog refresh SHALL not delay initial editor readiness or trigger billed inference automatically; connection verification or generation remains user initiated.
#### Scenario: Slow account verification
- **WHEN** provider discovery or a model request is slow or offline
- **THEN** local editing remains responsive and the request reports its own state without blocking application startup.
#### Scenario: Cancel or restart
- **WHEN** a run is cancelled or the engine restarts
- **THEN** its late response cannot mutate the document and no automatic billed retry occurs.

### Requirement: Privacy-preserving diagnostics
Support diagnostics SHALL exclude credential values, account session files, raw provider stderr, prompts and design contents by default. Diagnostic export SHALL show a preview and require explicit destination selection; releases SHALL contain no developer identities beyond public author attribution or runtime user data.
#### Scenario: Export a support report
- **WHEN** the user exports diagnostics after provider failure
- **THEN** the report contains versions and safe failure codes with sensitive content redacted and is saved only after confirmation.
