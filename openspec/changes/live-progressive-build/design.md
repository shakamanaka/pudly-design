## Verified transports (2026-11-29)
- **Claude:** `claude -p --output-format stream-json --verbose --include-partial-messages --json-schema …`.
  - A `content_block_start` for `tool_use` named `StructuredOutput` opens an attempt. Its `input_json_delta.partial_json` chunks form the operations JSON.
  - Each new `StructuredOutput` block is a new provider attempt.
- **Codex:** `codex app-server` speaks JSON-RPC over stdio, one JSON object per line.
  - Sequence: `initialize` (clientInfo), then the `initialized` notification, then `thread/start` with `{ model, sandbox: 'read-only', approvalPolicy: 'never', ephemeral: true, cwd }`, then `turn/start` with `{ threadId, input: [{ type: 'text', text, text_elements: [] }], outputSchema, effort }`.
  - Notifications include `item/agentMessage/delta` (`{ itemId, delta }`), `thread/tokenUsage/updated`, `item/completed` and `turn/completed` (with the turn items, including the `agentMessage` text).
  - The protocol is experimental. Generate the TypeScript types with `codex app-server generate-ts`, and pin and verify them against the installed CLI version.
  - Isolation: `exec` currently uses `--ignore-user-config`, disables `features.shell_tool`, `unified_exec`, `multi_agent` and `web_search`, sets `shell_environment_policy.inherit="none"`, and runs a read-only sandbox in a temp cwd. The app-server probe loaded 11 user MCP servers. The transport must reach equivalent isolation (for example with `-c` overrides that clear MCP servers and disable the same features, or an isolated `CODEX_HOME` that keeps only authentication). Fall back to `exec` whenever that cannot be verified at startup.
  - Any server-initiated request, such as an approval, is denied.

## Components
1. **`src/adapters/providers/streaming-operations.ts`.** A pure incremental parser with `push(chunk): RawOperation[]` and `state: 'streaming' | 'broken' | 'complete'`. It tracks the top-level object, finds the `operations` key and its array, and slices each element with string- and escape-aware depth counting. Each element is parsed with `JSON.parse`.
2. **`src/adapters/codex/app-server-transport.ts`.** A JSON-RPC client over an injected child process. It exposes `runTurn({ prompt, schema, model, effort, signal }): AsyncIterable<{ type: 'delta', text } | { type: 'usage', … } | { type: 'final', text }>`, supports cancellation (`turn/interrupt` when the protocol has it, otherwise a kill), enforces timeouts and isolation, and is tested with a fake child.
3. **Adapter wiring.**
   - Claude: feed `input_json_delta` into a parser per attempt, emit `operation-draft` and `draft-reset`, and keep the final `structured_output` authoritative.
   - Codex: use the app-server transport when it is enabled and verified, keeping `exec` as the fallback. The final text stays authoritative.
   - Draft operations are normalized with the protocol's single-operation wire normalizer. Normalization failures mark the draft broken and do not fail the run.
4. **Service and API.**
   - `ManagedRun.draft = { attemptIndex, providerAttempt, operations: Operation[], broken: boolean, resets: number }`, kept in memory only.
   - `GET /api/runs/:id/draft?after=<n>` returns `{ attemptIndex, providerAttempt, total, operations: Operation[] (from n), broken, resets, live: boolean }`.
   - Cap the draft at `MAX_RUN_OPERATIONS`. The draft is cleared at terminal states.
5. **UI.**
   - `LiveBuildCanvas.vue` receives `baseDocument` and `operations`. It applies operations incrementally, tolerant of invalid steps (they are skipped and counted), with a read-only render that follows the `BuildReplayPlayer` pattern. It shows the label and the skipped count.
   - `App.vue` polls the draft about every 400 ms while the run is generating and the provider is live-capable. It shows the overlay in place of the canvas, with a "Hide live view" toggle, and removes it at commit or failure. The current-run area states when live view is unavailable.

## Work packages
| Pkg | Files | Depends on |
| --- | --- | --- |
| L1 | `streaming-operations.ts` and tests; `app-server-transport.ts` and tests (fake child), plus a live probe script under `tooling/`; `LiveBuildCanvas.vue` and tests | none (new files only) |
| L2 | Claude and Codex adapter wiring, the ProjectService draft, the router draft route, App overlay and polling, e2e | L1, compact-operation-wire |
