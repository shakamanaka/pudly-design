## 1. Primitives (L1)
- [x] 1.1 Incremental operations parser, with arbitrary-chunking property tests and broken-stream tests.
- [x] 1.2 Codex app-server transport: JSON-RPC, deltas, usage, final text, cancel, timeout, deny server requests, isolation. Fake-child tests and a live probe script.
- [x] 1.3 `LiveBuildCanvas.vue`: tolerant incremental render, label and skipped count, reduced motion. Component tests.

## 2. Wiring (L2)
- [ ] 2.1 Claude adapter draft events, per provider attempt, with reset on retry.
- [ ] 2.2 Codex adapter: app-server path with verified isolation, and `exec` fallback.
- [ ] 2.3 In-memory ProjectService draft and `GET /api/runs/:id/draft`, cleared at terminal states.
- [ ] 2.4 App live overlay, polling, hide toggle and the unavailable state. E2E with a streaming fixture.

## 3. Acceptance
- [ ] 3.1 Real Claude and Codex runs show layers appearing before completion, with screenshots over time and a video. Independent QA.
