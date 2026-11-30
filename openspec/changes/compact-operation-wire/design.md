## Baseline evidence
Four trials of the exact production prompt and schema with `claude-haiku-5-5` at effort low:
- 4 of 9 attempts were rejected, with `Expecting ',' delimiter`.
- Every rejected payload closed the root early at depth 9.
- Every message had `stop_reason` `tool_use`, and there were no control characters.
- Successful payloads were 31–36 KB: explicit nulls took 23–26 % and px literal objects 16 %.

The harness and analyzer are in the session scratchpad. Port them into `tooling/wire-trials/` as part of task 3.1.

## Wire forms
- `Measure` on the wire is `number | { kind: 'literal', value, unit: 'px' } | { kind: 'token', tokenId }`.
- Padding on the wire is `Measure | { top, right, bottom, left }`.
- The parser in `protocol.ts` maps the wire forms to canonical forms before `parseBatch`. Canonical domain types do not change.

## Schema modes
`buildResponseSchema(capabilities, { mode: 'strict' | 'relaxed' })`:
- **strict** (Codex): the current behavior, with nullable members always required.
- **relaxed** (Claude, MiniMax): for every object, the `required` list holds only discriminators and truly required fields. Nullable optional members drop their null branch and can simply be omitted.

`compactSchema` `$defs` reuse remains. The adapters choose the mode: `providerPrompt` takes the provider name and must also pass the mode.

## Claude partial messages
Add `--include-partial-messages` to the Claude args. While parsing:
- Accumulate `input_json_delta` per content block, keyed by the `tool_use` id.
- When a matching `tool_result` is an error or a retry, run `JSON.parse` on the accumulated text to get the error position, and store `{ bytes, error, position, context (≤240), tail (≤160) }` in that retry entry. The existing `messages` array stays as is.
- The extra stream events must not break the existing telemetry and result parsing. Bound the memory: stop accumulating above 2 MiB per block.

## Measurement protocol
- Two arms, compact vs verbose. Both use the same Faro Andino prompt and the same CLI flags as production, at least 6 trials each.
- Run them in parallel, with at most 4 at a time.
- Report the rejection rate per attempt, the trials that needed retries, the outcome distribution, the median output tokens, the median duration and the median operation count.
- Evidence goes under `.codex-design/wire-trials/`.
