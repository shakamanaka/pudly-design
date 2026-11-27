# Run observability and progressive build · feasibility

Date: 2026-11-26. Status: feasibility only, nothing implemented. Line references are for the working tree at that date (uncommitted edits present).

## Questions

1. **Per-phase observability.** For each AI design run, can Pudly show the main prompt, every later phase (initial generation → QA finding → repair → browser geometry review), the exact prompt of each phase, what was flagged to trigger the next phase, and per-phase metrics (duration, tokens, cost, retries)?
2. **Progressive build.** Can Pudly show, from an empty page, how the agent builds the design step by step as an animation?

## What exists today

| Area | Today | Reference |
| --- | --- | --- |
| Phases | `QUEUED → PLANNING → RUNNING → VALIDATING_OPERATIONS → APPLYING → RENDERING → QA → SUCCEEDED/FAILED`. | `src/domain/types.ts:322` |
| Repair loop | At most one composition repair. Feedback is the QA `message` strings appended to the user prompt. The codes are not sent. | `src/application/project-service.ts:295-332` |
| Geometry review | Runs in the browser after commit. Returns the first issue only. A failure ends the run as `FAILED` with the revision already saved. No re-prompt. | `src/App.vue`, `src/ui/components/CanvasGeometryReview.vue` |
| Prompt | Only the raw `userRequest` is persisted. The assembled prompt (brief, operation reference, request JSON) and the repair prompt are built in memory and discarded. | `src/adapters/providers/shared.ts:16-37`, `codex-cli-adapter.ts:377-388` |
| Events | In memory only and lost on restart. No attempt id. Only `state` events carry a timestamp. | `project-service.ts:26, 66, 303` |
| Diagnostics | `qaResults` is overwritten per attempt. The finding that triggered a successful repair is lost. | `project-service.ts:328` |
| Tokens and cost | Discarded by every adapter. Codex ignores `turn.completed.usage`. Claude keeps only `structured_output` from the `result` line. The model-duel numbers came from an untracked PATH shim (`.codex-design/model-duel/telemetry.py`). | `codex-cli-adapter.ts:142-154`, `claude-code-adapter.ts:84-105` |
| Committed operations | Persisted in order, with `snapshotBefore` and `snapshotAfter`. The array order is the exact application order. | `project-service.ts:147-165, 335` |
| Applying a prefix | `applyBatch` validates the document after every operation, so every prefix of an accepted batch is a valid document. `applyOne` is module-private. | `src/domain/operations.ts:250, 354, 393-397` |

## Provider capabilities (verified with live probes, 2026-11-26)

**Claude Code 2.1.332**, `claude -p --output-format stream-json --verbose --include-partial-messages --json-schema … --model claude-haiku-5-5`:

- The structured response arrives as a `StructuredOutput` `tool_use` block. Its input streams as `input_json_delta` events: 32 deltas for a 6-item probe. Operations can be parsed as each array element closes.
- The CLI acknowledges each structured-output attempt with a `tool_result` message ("Structured output provided successfully"). A rejected attempt should show the validation error in the same place. That would explain `error_max_structured_output_retries`. Not yet observed on a failing case.
- The `result` line carries `usage` (input, cache creation, cache read, output, thinking tokens), `total_cost_usd`, `duration_ms`, `duration_api_ms`, `num_turns` and `session_id`.
- A `rate_limit_event` reports the five-hour and seven-day window utilization.

**Codex CLI 0.166.0**, `codex exec --json --output-schema …`:

- Emits `thread.started`, `turn.started`, a single `item.completed` (`agent_message`) and `turn.completed`. The final message is not streamed in parts.
- `turn.completed.usage` carries `input_tokens`, `cached_input_tokens`, `cache_write_input_tokens`, `output_tokens` and `reasoning_output_tokens`. No cost is reported.
- `codex app-server` is experimental and might stream message deltas. Not verified.

## Feasibility

### 1. Per-phase observability: feasible

All of the data is either already available to the adapters or derivable. The work is plumbing and persistence:

1. **Adapter telemetry.** Extend the `CodingAgent` response with `usage`, `costUsd?`, `durationMs`, `providerSessionId?` and `providerRetries[]`. Claude reads these from the `result` line and the `tool_result` messages. Codex reads them from `turn.completed`. MiniMax gets the same fields where its API reports them.
2. **Attempt records.** Add `attempts[]` to `AgentRunRecord`. Each attempt records:
   - index and kind (`initial`, `composition-repair`, later `geometry-repair`);
   - start and end times, and the timestamped phase transitions;
   - a prompt reference (a hash plus a sidecar file under the run directory, because prompts reach about 28 KB and the record cap is 8 MB);
   - the trigger diagnostics, with codes and messages;
   - the proposed operation count and the outcome;
   - the telemetry from step 1.

   This needs `formatVersion: 2`, the validator whitelist (`run-record.ts:129`) and a migration for older records.
3. **Prompt diff.** Attempts share the brief, so the UI shows the first prompt in full and later prompts as a diff. Today the diff is the appended repair feedback.
4. **Geometry result.** Persist a structured result per viewport, including success and duration, and report every issue instead of only the first one.
5. **UI.** A run list per project and a timeline per run: phase rows with duration and tokens, a "Flagged" block naming what triggered the next phase, and a prompt viewer.

This changes externally observable behavior and the run-record format, so it needs an OpenSpec change before implementation.

### 2. Progressive build: feasible as a replay; live only for Claude

- **Replay (high confidence).** Start from `snapshotBefore`, apply the committed operations one at a time and render each intermediate document. This needs an exported incremental applier, because calling `applyBatch` on every prefix is O(n²) with up to 500 operations. It also needs a read-only canvas, using the same pattern as `CanvasGeometryReview`.
  - The order is the model's real authoring order, with parents before children.
  - The timing is synthetic, because no per-operation timestamps exist. Pacing by operation size is an honest option, provided it is labeled as such.
  - The result can also be recorded to video with Playwright for presentations.
- **Showing the repair as a second take.** This requires storing the rejected first draft's operations, which is covered by attempt records.
- **Live build with Claude (medium confidence).** An incremental JSON parser over the `input_json_delta` events can emit each operation as it closes. The editor can then show a provisional draft in real time.
  - The draft must be labeled as not yet validated. Validation is atomic, and a later rejection or CLI retry discards it.
  - Each CLI retry starts a new `tool_use` block, so the draft restarts.
- **Live build with Codex.** Not possible through `codex exec --json`. The only option is replay.

## Open risks

- Storing prompts on disk keeps the full document fragment. The project stays local-first, but each run directory needs the same retention cap as run records.
- The cost is reported only by Claude. For Codex it would have to be estimated from tokens, and must be labeled as an estimate or omitted.
- Claude's retry reasons are inferred from the stream format and still need confirmation on a real failing run.
