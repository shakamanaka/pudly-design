## Context
Read `docs/run-observability-feasibility.md` first: it has the current-state map with code references and the live probes of the provider CLIs. `DesignDocument` stays authoritative. Telemetry is observational and never changes validation, repair or commit decisions.

## Domain types (`src/domain/types.ts`, pure)
```ts
type ProviderUsage = {
  inputTokens?: number; cachedInputTokens?: number; cacheWriteInputTokens?: number;
  outputTokens?: number; reasoningOutputTokens?: number;
};
type ProviderFormatRetries = { count: number; messages: string[] };   // ≤10 messages, ≤500 chars each
type ProviderTelemetry = {
  usage?: ProviderUsage;
  costUsd?: number;                 // only when the provider reports it
  providerDurationMs?: number;
  providerSessionId?: string;
  formatRetries?: ProviderFormatRetries;
};
type RunAttemptKind = 'initial' | 'composition-repair';
type RunAttemptOutcome = 'committed' | 'repair-requested' | 'rejected' | 'failed' | 'cancelled';
type RunAttempt = {
  index: number; kind: RunAttemptKind;
  startedAt: string; finishedAt?: string;
  phases: { state: RunState; at: string }[];
  prompt?: { sha256: string; bytes: number; retained: boolean };
  promptDelta?: string;             // suffix appended relative to attempt 0; absent for attempt 0
  trigger: Diagnostic[];            // what caused this attempt (empty for initial)
  findings: Diagnostic[];           // validation/QA issues on this attempt's output
  proposedOperationCount?: number;
  draftOperations?: Operation[];    // only for attempts that were NOT committed; bounded by MAX_RUN_OPERATIONS
  outcome?: RunAttemptOutcome;
  telemetry?: ProviderTelemetry;
};
type GeometryIssue = { code: 'text-overlap' | 'text-overflow' | 'horizontal-overflow'; width: number; nodeId?: string };
type RenderReviewResult = {
  startedAt: string; durationMs: number; outcome: 'passed' | 'failed' | 'error';
  viewports: { width: number; issues: GeometryIssue[] }[];  // ≤20 issues per viewport
  message?: string;
};
```
`AgentRunRecord` gains `attempts?: RunAttempt[]`, `timeline?: { state: RunState; at: string; attemptIndex?: number }[]` and `renderReview?: RenderReviewResult`. Records are written with `formatVersion: 2`. Version 1 records load without these fields. The validator (`src/application/run-record.ts`) whitelists and bounds every new field. All records must still fit within `MAX_RUN_RECORD_BYTES`.

## Adapter contract
`CodingAgent.execute` may yield two new event kinds. Both are optional for adapters, and the application tolerates their absence.
- `{ type: 'attempt-input'; prompt: string }`, emitted once before the provider is invoked, carrying the exact assembled bytes sent on stdin or in the request body.
- `{ type: 'telemetry'; telemetry: ProviderTelemetry }`, emitted at most once, after the provider exits. It is emitted on failure as well when the data is available, for example Claude's error `result` line.

Parsing per provider:
- **Claude.** `responseBody` already iterates over the stream-json lines.
  - From `type:'result'`, read `usage.input_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`, `output_tokens`, `output_tokens_details.thinking_tokens` (mapped to `reasoningOutputTokens`), `total_cost_usd`, `duration_ms` and `session_id`.
  - For format retries, take each `type:'user'` message whose `tool_result` belongs to a `StructuredOutput` tool_use (match by `tool_use_id`) and whose content is not the success acknowledgement. Count it and keep a bounded copy of its message.
  - On `error_max_structured_output_retries`, emit the telemetry before throwing. The diagnostic message must say that the cause was format retries and include the count.
- **Codex.** `parseLine` must stop ignoring `turn.completed`. Map its `usage` fields as follows: `input_tokens`, `cached_input_tokens`, `cache_write_input_tokens` (to `cacheWriteInputTokens`), `output_tokens` and `reasoning_output_tokens`. Codex reports no cost. The duration is measured by the adapter.
- **MiniMax.** Map the `usage` of the response if present. Otherwise emit no usage.

Shared rule: these numbers come only from the provider's own output. Unparseable or negative values are dropped.

## Application (`ProjectService`)
- Create a `RunAttempt` at the start of each loop iteration (`project-service.ts` ~295) and close it with its outcome.
  - Attempt 0 has kind `initial`. The repair attempt has kind `composition-repair`, its `trigger` holds the previous attempt's `findings`, and its `promptDelta` holds the appended feedback string.
- On `attempt-input`, hash the prompt and save it through a new port, `RunArtifactStore.savePrompt(runId, attemptIndex, text)`, with a 1 MiB per-file bound. Above the bound, keep the hash and mark it `retained: false`.
- Record findings in the attempt before overwriting `record.qaResults`. Existing `qaResults` and `validationResults` keep their current semantics for compatibility.
- Append every state transition to `record.timeline`, and to the current attempt's `phases`, with timestamps.
- Accept an optional structured `review` in `acknowledgeRendered`. Validate it (widths in {375, 768, 1440}, bounded issues, node ids that exist in the document) and persist it as `renderReview`. Pass/fail still follows `success` and `message`.
- Replace `'Codex did not return…'` with provider-neutral messages. A separate package (0) handles this.

## Persistence (`src/adapters/persistence`)
`LocalRunArtifactStore` writes `runs/<runId>/attempt-<n>.prompt.txt` atomically, with owner-only permissions matching the run store. Pruning a run record removes its artifact directory. The `RunArtifactStore` port lives in `src/application`.

## Local API (`server/router.ts`)
- `GET /api/runs` (existing) returns records, including `attempts`, `timeline` and `renderReview`. Draft operations are omitted from the list response.
- `GET /api/runs/:id` (existing) returns the full record and events.
- `GET /api/runs/:id/attempts/:n/prompt` returns `text/plain; charset=utf-8` with the exact bytes, or 404 when the prompt was not retained.
- `GET /api/runs/:id/replay` returns `{ baseDocument, operations, committedRevision }`. `baseDocument` comes from the `snapshotBefore` history snapshot. It returns 409 with a readable reason when the run committed nothing or the snapshot is gone.
- The new GET routes follow the existing loopback and origin policy.

## Replay (domain + UI)
- `src/domain/replay.ts` exports `replaySteps(base: DesignDocument, operations: Operation[]): Iterable<{ index: number; document: DesignDocument }>`. It applies one operation at a time, reusing the private `applyOne` path in `operations.ts`, which is exported for this purpose under an internal name. It validates after each step, exactly as `applyBatch` does. It is incremental (O(n) applications), not by repeated prefix batches. The final document must deep-equal `applyBatch` on the full list.
- `src/ui/components/BuildReplayPlayer.vue` receives `baseDocument` and `operations`. It renders a read-only canvas from the existing canvas components, like `CanvasGeometryReview`, and offers play/pause, step back/forward, a scrubber, speeds (0.5×/1×/2×/4×) and a viewport switch (375/768/1440).
  - The label reads: "Model's authoring order · simulated timing".
  - It honours `prefers-reduced-motion` by stepping without transitions.
- Wiring the player into App.vue is package C.

## UI (package C)
- **`RunsPanel.vue`:** lists runs for the current document, newest first. Each row shows provider and model, state, total duration and summed tokens.
- **`RunTimeline.vue`:** shows one card per attempt with kind, phase durations, tokens by category, provider-reported cost (labeled as reported by the provider) and format retries. Each card has a **Flagged** section with the trigger and findings, and a prompt disclosure: the full text for attempt 0 and the delta for later attempts, with a button to load the full prompt. The render review card lists each viewport's pass/fail and its issues. A **Replay build** button opens the player.
- `CanvasGeometryReview.vue` returns all issues per viewport (bounded) plus `durationMs`. `App.vue` sends them as `review` in the acknowledgement.
- The UI stays in English, like the rest of the app. Controls use native elements and must be keyboard reachable, with no horizontal overflow at 375 px.

## Work packages and file ownership
| Pkg | Owner | Files |
| --- | --- | --- |
| 0 | done separately | port configurability, provider-neutral messages and defaults |
| A | backend | `src/domain/types.ts`, `src/application/run-record.ts`, `src/application/project-service.ts`, new `src/application/run-artifacts.ts`, `src/adapters/providers/*`, `src/adapters/codex/codex-cli-adapter.ts`, `src/adapters/persistence/*`, `server/router.ts`, `server/index.ts`, `docs/local-api-contract.md`, and their tests |
| B | replay engine | `src/domain/operations.ts` (export only), new `src/domain/replay.ts`, new `src/ui/components/BuildReplayPlayer.vue`, and their tests |
| C | integration UI | `src/App.vue`, `src/ui/components/CanvasGeometryReview.vue`, new `RunsPanel.vue`, new `RunTimeline.vue`, e2e specs, `src/ui/api.ts` (or the equivalent client) |

Packages A and B run in parallel in separate worktrees. Package C starts after both merge. QA is performed by agents other than the implementers.

## Risks
- Prompts contain the full document fragment. They stay local, owner-only and bounded, and are pruned together with their runs.
- Claude's retry messages are inferred from the stream format. A fixture covers the parser, and a real failing run confirms it when one is available.
- Draft operations add to the record size. They are bounded, and the existing 8 MB cap still applies.
