## Why
Claude Haiku 5.5 often fails Pudly's structured design output. We ran 4 trials with the exact production prompt and schema (claude-haiku-5-5, effort low, 2026-11-29):
- 4 of 9 `StructuredOutput` attempts were rejected as unparseable JSON, and 2 of the 4 trials needed retries.
- One trial fell to 15 operations after three rejections. That repeats the "Parcial" outcome seen in the live acceptance run 9cfea175.

None of the failures were truncation: each message stopped with `tool_use` and had a complete tail. None involved control characters. Every rejected payload had unbalanced brackets around the deepest structures, closing the root early at maximum depth 9.

The wire format is the cause:
- 23–26 % of the bytes are explicit `"field":null` members. The schema marks every property as required, which suits OpenAI strict mode but is not needed for Claude.
- 16 % of the bytes are `{"kind":"literal","value":N,"unit":"px"}` objects, nested under padding, layout and responsive overrides.

A shorter and shallower wire format should cut the bracket-balancing errors without changing the domain.

## What Changes
- Wire measures accept a bare number, meaning a pixel literal, as well as the existing literal and token objects. Uniform padding accepts a single measure.
- Each provider gets its own schema mode:
  - **Codex** keeps a strict schema, with every property required and nullable.
  - **Claude Code and MiniMax** get a relaxed schema: optional members may be omitted, while `additionalProperties: false` and the enums remain.
- The protocol parser normalizes both forms into the existing canonical domain operations before validation. Domain types, the validation rules and stored documents are unchanged.
- The operation reference examples use the compact form.
- The Claude adapter captures the full rejected `StructuredOutput` input from the partial-message stream. It records the byte size, the parse-error position, a short context and the tail, all bounded, as format-retry diagnostics.
- An A/B measurement with the same prompt and n ≥ 6 trials per arm is recorded in `docs/`.

## Capabilities
### New Capabilities
- `compact-operation-wire`: provider-specific compact wire schemas, normalized to canonical operations.
### Modified Capabilities
None. Canonical operations and validation are unchanged.

## Impact
Affects `src/adapters/codex/protocol.ts`, `operation-reference.ts`, the provider adapters (schema mode and Claude partial-message capture), and the tests.
