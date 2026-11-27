## ADDED Requirements

### Requirement: Provider-reported attempt telemetry
Each provider adapter SHALL report, per attempt, the telemetry its provider actually exposes. That covers token usage by category, provider-reported cost, provider duration, provider session id and structured-output format retries. An adapter SHALL NOT fabricate, estimate or carry over a value that the provider did not report.

#### Scenario: Claude Code result
- **WHEN** Claude Code finishes an attempt with a `result` line
- **THEN** the attempt records the input, cache-creation, cache-read, output and thinking tokens, `total_cost_usd` as a provider-reported cost, the duration and the session id

#### Scenario: Claude format retries
- **WHEN** Claude Code rejects one or more `StructuredOutput` attempts before succeeding or before failing with `error_max_structured_output_retries`
- **THEN** the attempt records the retry count and the bounded rejection messages from the stream. The run diagnostic names format retries as the failure cause.

#### Scenario: Codex usage
- **WHEN** Codex CLI emits `turn.completed` with usage
- **THEN** the attempt records the input, cached input, cache-write, output and reasoning tokens, and records no cost

#### Scenario: Missing telemetry
- **WHEN** a provider omits usage or the process fails before reporting it
- **THEN** the attempt shows those metrics as unavailable rather than zero

### Requirement: Attempt records with prompt provenance
Every generation run SHALL persist one record per provider attempt. Each record contains:
- the attempt kind;
- timestamped phase transitions;
- a SHA-256 reference to the exact assembled prompt;
- the prompt delta against attempt 0;
- the diagnostics that triggered the attempt;
- the findings on the attempt's own output;
- the proposed operation count and the outcome.

#### Scenario: Composition repair
- **WHEN** attempt 0 fails composition review and attempt 1 succeeds
- **THEN** attempt 0 keeps its findings and its uncommitted operations (bounded), and attempt 1 lists those findings as its trigger. Attempt 1's prompt delta is exactly the repair feedback that was appended. The trigger survives after the run succeeds.

#### Scenario: Exact prompt retrieval
- **WHEN** the user opens an attempt's prompt
- **THEN** the local API returns the exact bytes that were sent to the provider, and they match the recorded hash and size

#### Scenario: Prompt retention
- **WHEN** run records are pruned at their retention cap, or a prompt exceeds the per-file size bound
- **THEN** the prompt sidecars are removed along with their run, or the prompt is marked as not retained, without failing the run

#### Scenario: Legacy record
- **WHEN** Pudly reads a version 1 run record
- **THEN** the run opens and lists normally, and its attempt details are shown as unavailable

#### Scenario: Provider identity
- **WHEN** a run uses any provider connection
- **THEN** every attempt and every diagnostic refers to that run's selected provider and model, never to a default provider

### Requirement: Structured browser geometry review result
The browser geometry review SHALL report a structured result. It lists every detected issue per viewport, up to a bound, and records the duration and the outcome. The result is persisted on the run whether the review passes or fails.

#### Scenario: Passing review
- **WHEN** a full-page revision passes at 375, 768 and 1440 px
- **THEN** the run records three passing viewports and the review duration

#### Scenario: Several issues
- **WHEN** a revision has text overflow at 375 px and text overlap at 768 px
- **THEN** both issues are recorded with their width, code and node, and the run fails with the same readable message as before

### Requirement: Committed build replay
Pudly SHALL replay a committed generation operation by operation. The replay starts from the document before the run and follows the committed authoring order. Each step SHALL be a validated document, and the last step SHALL equal the committed revision's document apart from the `revision` counter, which replay does not advance.

#### Scenario: Replay from an empty page
- **WHEN** the user replays a run that created a page on an empty document
- **THEN** the player starts empty, adds one operation per step, and its last frame matches the committed revision

#### Scenario: Honest pacing
- **WHEN** the replay plays
- **THEN** the player labels the order as the model's and the timing as simulated

#### Scenario: Unavailable replay
- **WHEN** a run committed nothing, or its base snapshot is no longer retained
- **THEN** the replay control is unavailable and explains why

### Requirement: Runs panel
The editor SHALL list the current project's runs, newest first, and show each run's attempt timeline.

#### Scenario: Run timeline
- **WHEN** the user opens a run
- **THEN** the panel shows its provider, model and effort, and for each attempt:
  - the phase durations, the tokens and the provider-reported cost when available;
  - the format retries;
  - a "Flagged" section with the trigger and the findings;
  - the prompt, in full for attempt 0 and as a delta for later attempts.

  The panel also shows the geometry review result for each viewport.

#### Scenario: Keyboard and narrow layout
- **WHEN** the panel is used with the keyboard only, or at 375 px wide
- **THEN** every control is reachable and labeled, and the panel has no horizontal overflow
