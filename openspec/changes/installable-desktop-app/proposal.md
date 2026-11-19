## Why
Pudly currently needs Node/npm, separate frontend/backend commands and a browser. The owner wants a fast installable application, explicitly starting with macOS on Apple Silicon and Intel. Installation must preserve the semantic engine, saved creations and account routing.

## What Changes
- Package a native Pudly window and bundled frontend/backend runtime; no user-installed Node/npm/Rust needed to open, edit or export.
- Recommend Tauri 2 with a bundled Node engine and a narrowly scoped native IPC broker; measure feasibility before release.
- Add macOS-native installation, lifecycle recovery, persistent application storage, optional legacy project import and Keychain-backed API credentials.
- Add Finder-compatible provider discovery, native file dialogs and independently measured performance/release gates.
- Produce separate signed/notarized Apple Silicon and Intel DMGs. Manual installation of later releases preserves data; automatic updating is deferred.
- Keep browser development mode and current authoritative DesignDocument/atomic operation/export contracts.

## Capabilities
### New Capabilities
- `desktop-application`: installation, window lifecycle, native bridge and local persistence compatibility.
- `desktop-provider-integration`: optional CLI discovery, sessions and native credential handling.
- `desktop-performance-release`: measurable responsiveness, signed distribution and native test evidence.
### Modified Capabilities
None. Existing domain contracts remain authoritative; implementation must reconcile transport-dependent application contracts before editing them.

## Impact
The first milestone is a development build with a Tauri host, bundled Node entry point, isolated Vue transport and native JSON save dialog. The later release work includes a desktop secret-store adapter, a production transport and a signed distribution workflow. Windows/Linux/mobile and Mac App Store distribution are excluded from the first release.
