## 1. Wire protocol
- [x] 1.1 Compact measure and uniform padding in the wire schema and parser normalization. Equivalence tests against the verbose forms, plus invalid compact values.
- [x] 1.2 Strict schema mode for Codex and relaxed mode for Claude and MiniMax. Normalization of omitted members. A test that checks the strict rules on the Codex schema.
- [x] 1.3 Operation reference examples in compact form for all providers.

## 2. Diagnostics
- [x] 2.1 The Claude adapter streams with `--include-partial-messages`, accumulates `StructuredOutput` input, and records bounded diagnostics for rejected payloads. Fixture tests.

## 3. Measurement
- [ ] 3.1 A/B trials with n ≥ 6 per arm on the same prompt, recorded in `docs/compact-wire-measurement.md` with the evidence paths.
