## Why
A Pudly run can pass through several phases: initial generation, composition repair, and browser geometry review. Today only the user's raw request, the final operation batch and the last attempt's diagnostics survive.

The following are discarded:
- the exact prompt each attempt sent;
- the finding that triggered a repair;
- the tokens, cost, timings and provider format retries of each attempt.

As a result, nobody can see what changed between phases, compare providers fairly, or explain a failure such as Claude's `error_max_structured_output_retries`. The research group also needs these per-phase measurements, and a way to show how the agent built a page step by step.

## What Changes
- **Provider-reported telemetry per attempt.** Adapters report token usage, provider-reported cost, provider duration, session id and structured-output format retries:
  - Claude Code reads them from its `result` line and its `StructuredOutput` tool results.
  - Codex CLI reads them from `turn.completed`.
  - MiniMax reports them where its response exposes usage.
- **Attempt records** on each run. Each attempt records:
  - its kind;
  - timestamped phase transitions;
  - a hashed reference to the exact assembled prompt, which is stored as a local sidecar file;
  - the prompt delta against the first attempt;
  - the diagnostics that triggered it;
  - the findings on its own output, and its outcome.

  The run record moves to format version 2. Version 1 records remain readable.
- **A structured browser geometry review.** It records every issue per viewport (bounded), its duration and its outcome, including when it succeeds.
- **A build replay.** It reconstructs a committed generation operation by operation, from the document before the run, in the model's real authoring order. Each step is a validated document.
- **A runs panel.** It shows, per project, every run and its attempt timeline, metrics, flagged findings, prompts and the replay player.

## Capabilities
### New Capabilities
- `run-observability`: per-attempt provenance, telemetry, prompts, findings and the build replay of design runs.
### Modified Capabilities
None. The geometry review result becomes structured, while its pass/fail semantics are unchanged.

## Impact
- Domain run types and the run-record validator.
- All provider adapters.
- The ProjectService generation loop, a new run-artifact persistence port, and the local API routes.
- The geometry review acknowledgement.
- A new domain stepwise applier.
- The App runs panel and replay player.
- Tests at every layer.

Out of scope:
- A live, streamed build. Claude streams structured output, but Codex does not.
- Cost estimation for providers that do not report cost.
- Changes to prompts or quality rules.
