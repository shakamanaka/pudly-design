## Why
The user wants to watch the design being built progressively whenever the provider makes it possible. Today the canvas changes only after the whole batch is validated and committed, and the replay exists only after the run ends.

Two live probes on 2026-11-29 confirmed that streaming is available:
- **Claude Code** streams the `StructuredOutput` input as `input_json_delta` events.
- **Codex** streams the schema-constrained final message as `item/agentMessage/delta` notifications through `codex app-server`: 80 deltas, and the joined text is valid JSON. `codex exec --json` emits only the final item.

## What Changes
- An incremental parser turns streamed JSON text into each complete element of the top-level `operations` array as soon as the element closes. Elements are normalized with the wire protocol.
- Adapters emit draft events:
  - `operation-draft`, carrying the attempt key, the index and the operation;
  - `draft-reset`, when a provider retry or a new attempt restarts the output.
- Claude uses the partial-message stream. Codex uses an app-server transport when it is available with the same isolation as `exec`; otherwise it falls back to `exec` without a live view. MiniMax stays non-live.
- The service keeps an in-memory draft per active run and exposes it incrementally through the local API.
- The canvas shows a live build overlay while the run is generating. It applies draft operations one at a time on top of the base document, labeled "Live draft · not validated". It restarts on a reset and is replaced by the committed document at commit.
- Atomic validation and commit are unchanged. A draft is never persisted as a document revision.

## Capabilities
### New Capabilities
- `live-progressive-build`: a streamed, non-authoritative, progressive draft view during generation.
### Modified Capabilities
None.

## Impact
Affects a new streaming parser, the Claude adapter, a new Codex app-server transport, the ProjectService draft state, the local API, an App canvas overlay, and the tests. It depends on `compact-operation-wire` for the normalization of wire operations.
