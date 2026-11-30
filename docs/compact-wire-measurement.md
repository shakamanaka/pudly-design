# Compact wire measurement · Claude Haiku 5.5

Date: 2026-11-29. Change: `compact-operation-wire`. Model `claude-haiku-5-5`, effort low, Claude Code 2.1.332 with production flags plus `--include-partial-messages`.

Both arms used the same Faro Andino full-page request and the same request JSON. Only the wire schema and the operation reference differed:
- **Baseline:** the verbose strict schema, with all members required and explicit nulls. Schema 12,655 B, prompt 23,905 B.
- **Compact:** the relaxed schema, with bare-number pixel measures and optional members omitted. Schema 10,858 B, prompt 22,258 B.

Trials ran 4 at a time. The harness is in `tooling/wire-trials/trial.sh` and the analyzer in `tooling/wire-trials/analyze.py`. The evidence is local in `.codex-design/wire-trials/{baseline,compact}/`, which is gitignored.

| Metric | Baseline (n=6) | Compact (n=6) |
| --- | ---: | ---: |
| `StructuredOutput` attempts rejected | 9 of 15 (60 %) | 4 of 10 (40 %) |
| Trials that needed a retry | 4 of 6 | 1 of 6 |
| Trials that degraded to a tiny result after retries | 3 of 6 (1, 8 and 15 ops) | 0 of 6 (minimum 29 ops) |
| Median final operations | 26.5 | 37 |
| Median output tokens | 46,499 | 15,705 |
| Median duration | 164.0 s | 62.7 s |
| Median provider-reported cost | USD 0.0265 | USD 0.0093 |

## Reading
- **No rejection was truncation.** Every rejected attempt ended with `stop_reason: tool_use`. Every one was a bracket-balance error (`Expecting ',' delimiter`), either a root closed early or an extra closing brace.
- **Fewer retries, but not a proven rate.** In the compact arm, all four rejections came from one trial, and the other five succeeded on the first attempt. With n=6 per arm, the drop in trials needing retries (4 → 1) is not statistically conclusive: Fisher's exact test gives p ≈ 0.24. Effort, token and duration gains appear in every compact trial.
- **What the retries cost.** In the baseline, each retry made the result smaller. The final payloads were 15, 8 and 1 operations, which is the "Parcial" pattern seen in the earlier acceptance run 9cfea175. The compact arm never degraded.
- **Where the remaining error happened.** The compact failure added an extra `}` after a `responsive[].overrides.layout` object, with an otherwise compact payload. Responsive overrides are now the deepest structure. Flattening them is the next candidate, for example as a separate operation or as per-breakpoint keys.

## Not shown
- The compact arm does not establish visual quality. These runs measure only protocol reliability and cost.
- Codex keeps the strict schema. This measurement did not exercise it.
