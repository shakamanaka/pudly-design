## 0. Provider neutrality and isolated ports
- [x] 0.1 Make the server port configurable (`PUDLY_PORT`, e2e `PUDLY_E2E_PORT`), keeping the loopback origin policy. Remove the default Codex fallback agent, the Codex-named run diagnostics and the Codex-first connection defaults.

## 1. Telemetry and attempt records (package A)
- [x] 1.1 Domain types, run-record format version 2 with a bounded validator, and version 1 compatibility tests.
- [x] 1.2 `attempt-input` and `telemetry` events. Claude result, usage, cost, session and format-retry parsing; Codex `turn.completed` usage; MiniMax usage when present. Fixture tests, including Claude `error_max_structured_output_retries`.
- [x] 1.3 ProjectService attempt lifecycle, timeline, trigger and findings retention, prompt delta, and the `RunArtifactStore` with a local implementation, bounds and pruning.
- [x] 1.4 Structured `review` acknowledgement validation and `renderReview` persistence.
- [x] 1.5 Local API: runs list fields, the prompt route and the replay route. Contract document and integration tests.

## 2. Replay engine (package B)
- [x] 2.1 `replaySteps` with per-step validation. The equivalence test against `applyBatch` covers an empty page, nested frames and vectors.
- [x] 2.2 `BuildReplayPlayer.vue`: read-only canvas, play/pause/step/scrub/speed/viewport, honest labelling and reduced motion. Component tests.

## 3. Integration UI (package C)
- [x] 3.1 The geometry review returns all bounded issues per viewport and its duration. App sends the structured review.
- [x] 3.2 Runs panel and attempt timeline with metrics, Flagged section, prompt disclosure and delta, render review, and a replay entry point.
- [x] 3.3 Browser tests: keyboard access, no overflow at 375 px, and replay ending on the committed document.

## 4. Acceptance
- [x] 4.1 Independent QA review of packages A–C, plus a visual evidence gallery at web/tablet/mobile × light/dark.
- [ ] 4.2 A real Claude Haiku 5.5 run and a real Codex run through Pudly's normal flow. Each records its attempts, tokens and timeline, and replays to its committed revision. A Claude format-retry case is recorded if one occurs naturally. Development journal and scenario traceability.
