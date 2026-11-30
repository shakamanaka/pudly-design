## ADDED Requirements

### Requirement: Incremental operation parsing
Pudly SHALL emit each element of the top-level `operations` array as soon as its closing token has streamed. Tracking SHALL be string- and escape-aware. A chunk boundary SHALL never cause an element to be emitted early or twice.

#### Scenario: Arbitrary chunking
- **WHEN** a valid response is streamed in chunks of any size, including chunks that split strings and escapes
- **THEN** the emitted elements equal `JSON.parse(full).operations`, in order

#### Scenario: Broken stream
- **WHEN** an element cannot be parsed, or the brackets become unbalanced
- **THEN** emission stops for that attempt, and a broken-draft signal is raised without throwing into the run

### Requirement: Live draft events
Live-capable adapters SHALL emit `operation-draft` and `draft-reset` events for the attempt in progress. The application SHALL keep these drafts in memory, separate from documents and history.

#### Scenario: Claude retry
- **WHEN** Claude starts a new `StructuredOutput` tool use after a rejected one
- **THEN** a `draft-reset` is emitted, and the next draft starts from index 0

#### Scenario: Codex transport
- **WHEN** the Codex app-server is available and isolation equivalent to `exec` can be configured
- **THEN** Codex runs emit drafts from the agent-message deltas. Otherwise Codex uses `exec` without drafts, and the UI explains that live view is unavailable for that run.

#### Scenario: Draft never persists
- **WHEN** a run fails, is cancelled or is rejected
- **THEN** no draft operation appears in the document, history, exports or run record

### Requirement: Live build canvas
While a run is generating and drafts exist, the editor SHALL show a live overlay. The overlay applies draft operations progressively on top of the base document, skips steps that are invalid and counts them, and labels itself as an unvalidated draft. The overlay SHALL restart on a reset and give way to the committed revision at commit.

#### Scenario: Watch the page form
- **WHEN** a Claude or Codex app-server run streams a page
- **THEN** layers appear on the canvas progressively before the run completes, labeled "Live draft · not validated"

#### Scenario: Provider without streaming
- **WHEN** the provider cannot stream, as with MiniMax or Codex on the `exec` fallback
- **THEN** the canvas behaves as it does today, and the current-run area states that live view is unavailable for that provider

#### Scenario: Reduced motion and control
- **WHEN** the user prefers reduced motion or hides the live view
- **THEN** draft updates still appear without animation, or are hidden on request without affecting the run
