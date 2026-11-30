## ADDED Requirements

### Requirement: Compact wire measures
Provider responses SHALL accept a bare finite number wherever a measure is expected, and SHALL treat it as a pixel literal. A single measure SHALL be accepted as uniform padding. The protocol parser SHALL normalize every compact form into the canonical domain operation before batch validation.

#### Scenario: Number as measure
- **WHEN** a provider proposes `"gap": 24`
- **THEN** the validated operation contains `{ kind: 'literal', value: 24, unit: 'px' }`, and the committed document is identical to the one produced by the verbose form

#### Scenario: Uniform padding
- **WHEN** a provider proposes `"padding": 32`
- **THEN** all four sides normalize to a 32 px literal

#### Scenario: Invalid compact value
- **WHEN** a compact measure is not finite or is out of range
- **THEN** the batch is rejected with the same diagnostics as the equivalent verbose value, and nothing is committed

### Requirement: Provider-specific schema mode
Codex SHALL receive a strict schema in which every property is required. Claude Code and MiniMax SHALL receive a relaxed schema in which optional members may be omitted. Both schemas SHALL keep `additionalProperties: false`, the enums and the operation discriminators. In both modes an omitted optional member SHALL normalize to the same value as an explicit null.

#### Scenario: Omitted optional members
- **WHEN** Claude omits `visible`, `style` and the constraints on a created node
- **THEN** the operation validates and commits exactly as it would with explicit nulls

#### Scenario: Codex strictness preserved
- **WHEN** Pudly builds the Codex output schema
- **THEN** it satisfies the strict structured-output rules: every property is required and `additionalProperties` is false at every object level

### Requirement: Rejected payload diagnostics
When Claude Code rejects a `StructuredOutput` attempt, Pudly SHALL record a bounded diagnostic from the streamed input: its byte size, the parse-error message and position, a context of at most 240 characters around the error, and a tail of at most 160 characters.

#### Scenario: Unbalanced brackets
- **WHEN** a rejected payload closes its root early
- **THEN** the attempt's format-retry entry shows the error position and its context, and the full payload is not stored

### Requirement: Measured effect
The change SHALL be accepted only with a recorded A/B measurement. Both arms use the same prompt, model and effort, with at least 6 trials each. The measurement reports the rejection rate per attempt, the share of trials that needed retries, the output tokens, the duration and the operation count.

#### Scenario: Recorded comparison
- **WHEN** the compact wire format is evaluated
- **THEN** `docs/compact-wire-measurement.md` lists both arms and the raw evidence paths, and states the result without overstating it

### Requirement: Flat responsive overrides
Provider responses SHALL accept flat responsive entries that name the breakpoint and carry the overridden members directly. The parser SHALL normalize them to canonical responsive overrides with deterministic ids and priorities.

#### Scenario: Flat tablet override
- **WHEN** a provider proposes `"responsive": [{ "at": "tablet", "layout": { "mode": "horizontal", "gap": 32 } }]`
- **THEN** the committed node has the same canonical responsive override as the equivalent verbose form
