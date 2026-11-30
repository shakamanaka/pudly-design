## 1. Wire protocol
- [x] 1.1 Compact measure and uniform padding in the wire schema and parser normalization. Equivalence tests against the verbose forms, plus invalid compact values.
- [x] 1.2 Strict schema mode for Codex and relaxed mode for Claude and MiniMax. Normalization of omitted members. A test that checks the strict rules on the Codex schema.
- [x] 1.3 Operation reference examples in compact form for all providers.

## 2. Diagnostics
- [x] 2.1 The Claude adapter streams with `--include-partial-messages`, accumulates `StructuredOutput` input, and records bounded diagnostics for rejected payloads. Fixture tests.

## 3. Measurement
- [x] 3.1 A/B trials with n ≥ 6 per arm on the same prompt, recorded in `docs/compact-wire-measurement.md` with the evidence paths.

## 4. Flat responsive overrides (follow-up from measurement)
- [x] 4.1 The wire `responsive` entries take a flat form `{ at: 'tablet' | 'desktop', layout?, visible? }` (the base layout is the mobile layout, so `mobile` is rejected with a diagnostic; full breakpoint token ids are still parsed but not advertised). Ids and priority are derived from the order, and the form normalizes to canonical overrides. Equivalence tests.
- [ ] 4.2 A/B with n ≥ 6 per arm: compact versus compact plus flat responsive, recorded in `docs/compact-wire-measurement.md`.
