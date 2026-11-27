import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ClaudeCodeAdapter } from '../../src/adapters/providers/claude-code-adapter.js';
import { parseClaudeTelemetry } from '../../src/adapters/providers/claude-telemetry.js';
import { isValidProviderTelemetry } from '../../src/domain/run-record.js';
import { MiniMaxAdapter } from '../../src/adapters/providers/minimax-adapter.js';
import { CodexCliAdapter } from '../../src/adapters/codex/index';
import type { CodingAgentEvent, CodingAgentRequest, ProviderTelemetry } from '../../src/domain/types.js';

const roots: string[] = [];
const codexFixture = join(process.cwd(), 'tests', 'adapters', 'fixtures', 'codex-cli-fixture.mjs');

afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))); });

async function root(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'pudly-telemetry-'));
  roots.push(directory);
  return directory;
}

function request(prompt = 'Build a hero section.'): CodingAgentRequest {
  return {
    runId: 'run-telemetry', documentId: 'doc', baseRevision: 0, prompt, selectedNodeIds: [],
    documentFragment: { documentId: 'doc', revision: 0, nodes: {}, tokens: {}, components: {} },
    resolvedContext: [], operationCapabilities: ['node.create'],
  };
}

async function claudeAdapter(lines: string[], exitCode = 0): Promise<{ adapter: ClaudeCodeAdapter; stdinPath: string }> {
  const directory = await root();
  const executable = join(directory, 'claude-fixture.mjs');
  const stdinPath = join(directory, 'stdin.txt');
  await writeFile(executable, `#!/usr/bin/env node
import { writeFile } from 'node:fs/promises';
let input = '';
for await (const chunk of process.stdin) input += chunk;
await writeFile(${JSON.stringify(stdinPath)}, input);
for (const line of ${JSON.stringify(lines)}) process.stdout.write(line + '\\n');
process.exitCode = ${exitCode};
`, { mode: 0o700 });
  await chmod(executable, 0o700);
  return { adapter: new ClaudeCodeAdapter({ executable, tempRoot: directory, model: 'haiku', effort: 'low', authSource: 'claude-subscription', timeoutMs: 5_000 }), stdinPath };
}

async function collect(stream: AsyncIterable<CodingAgentEvent>): Promise<{ events: CodingAgentEvent[]; error?: Error & { code?: string } }> {
  const events: CodingAgentEvent[] = [];
  try { for await (const event of stream) events.push(event); }
  catch (error) { return { events, error: error as Error & { code?: string } }; }
  return { events };
}
const telemetryOf = (events: CodingAgentEvent[]): ProviderTelemetry | undefined => events.find(event => event.type === 'telemetry')?.telemetry;

const toolUse = (id: string) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'StructuredOutput', input: { operations: [] } }] } });
const toolResult = (id: string, content: unknown, isError?: boolean) => JSON.stringify({ type: 'user', message: { role: 'user', content: [{ tool_use_id: id, type: 'tool_result', content, ...(isError ? { is_error: true } : {}) }] } });
const ACK = 'Structured output provided successfully';
const usage = { input_tokens: 4, cache_creation_input_tokens: 120, cache_read_input_tokens: 900, output_tokens: 61, output_tokens_details: { thinking_tokens: 17 } };
const success = (extra: Record<string, unknown> = {}) => JSON.stringify({
  type: 'result', subtype: 'success', is_error: false, duration_ms: 4321, duration_api_ms: 4000, num_turns: 2, total_cost_usd: 0.0123,
  session_id: 'session-abc', usage, structured_output: { operations: [], summary: 'ok' }, ...extra,
});

describe('Claude Code telemetry', () => {
  it('reports usage, provider cost, duration and session from the result line, plus the exact stdin prompt', async () => {
    const { adapter, stdinPath } = await claudeAdapter([toolUse('toolu_1'), toolResult('toolu_1', ACK), success()]);
    const { events, error } = await collect(adapter.execute(request(), new AbortController().signal));
    expect(error).toBeUndefined();
    const { wallClockMs, ...reported } = telemetryOf(events)!;
    expect(reported).toEqual({
      usage: { inputTokens: 4, cachedInputTokens: 900, cacheWriteInputTokens: 120, outputTokens: 61, reasoningOutputTokens: 17 },
      costUsd: 0.0123, providerDurationMs: 4321, providerSessionId: 'session-abc',
    });
    // Provider-reported and locally measured durations stay separate fields.
    expect(wallClockMs).toBeGreaterThanOrEqual(0);
    const input = events.find(event => event.type === 'attempt-input');
    expect(input && input.type === 'attempt-input' ? input.prompt : undefined).toBe(await readFile(stdinPath, 'utf8'));
    expect(events.findIndex(event => event.type === 'attempt-input')).toBeLessThan(events.findIndex(event => event.type === 'telemetry'));
  });

  it('counts rejected StructuredOutput tool results as format retries and keeps bounded messages', async () => {
    const long = 'x'.repeat(900);
    const { adapter } = await claudeAdapter([
      toolUse('toolu_1'), toolResult('toolu_1', 'operations[0].type must be one of the allowed values', true),
      toolUse('toolu_2'), toolResult('toolu_2', [{ type: 'text', text: long }]),
      toolUse('toolu_3'), toolResult('toolu_3', ACK),
      toolResult('toolu_other', 'unrelated tool failure', true),
      success(),
    ]);
    const { events, error } = await collect(adapter.execute(request(), new AbortController().signal));
    expect(error).toBeUndefined();
    const retries = telemetryOf(events)?.formatRetries;
    expect(retries?.count).toBe(2);
    expect(retries?.messages).toEqual(['operations[0].type must be one of the allowed values', 'x'.repeat(500)]);
  });

  it('reports telemetry and names format retries when Claude exhausts them', async () => {
    const { adapter } = await claudeAdapter([
      toolUse('toolu_1'), toolResult('toolu_1', 'schema violation one', true),
      toolUse('toolu_2'), toolResult('toolu_2', 'schema violation two', true),
      toolUse('toolu_3'), toolResult('toolu_3', 'schema violation three', true),
      JSON.stringify({ type: 'result', subtype: 'error_max_structured_output_retries', is_error: true, duration_ms: 900, total_cost_usd: 0.004, session_id: 's-1', usage }),
    ], 1);
    const { events, error } = await collect(adapter.execute(request(), new AbortController().signal));
    expect(error?.code).toBe('protocol.invalid_response');
    expect(error?.message).toMatch(/3 structured-output format retries/);
    const telemetry = telemetryOf(events);
    expect(telemetry?.formatRetries).toEqual({ count: 3, messages: ['schema violation one', 'schema violation two', 'schema violation three'] });
    expect(telemetry?.costUsd).toBe(0.004);
    expect(telemetry?.usage?.outputTokens).toBe(61);
  });

  const retriesOf = (lines: string[]) => parseClaudeTelemetry(lines.join('\n'))?.formatRetries;
  it('derives retries structurally from StructuredOutput attempts, not from acknowledgement wording', () => {
    // Success with a changed acknowledgement, or an empty one, is never a retry.
    expect(retriesOf([toolUse('a'), toolResult('a', 'Done.'), success()])).toBeUndefined();
    expect(retriesOf([toolUse('a'), toolResult('a', ''), success()])).toBeUndefined();
    expect(retriesOf([toolUse('a'), toolResult('a', [{ type: 'text', text: ACK }]), success()])).toBeUndefined();
    expect(retriesOf([toolUse('a'), toolResult('a', [], false), success()])).toBeUndefined();
    // Two attempts then success: one retry, whose message is the rejection (even with new wording and no is_error).
    expect(retriesOf([toolUse('a'), toolResult('a', [{ type: 'text', text: 'Rejected: schema mismatch' }]), toolUse('b'), toolResult('b', 'Accepted.'), success()])).toEqual({ count: 1, messages: ['Rejected: schema mismatch'] });
    // is_error with empty content still counts as a rejection message.
    expect(retriesOf([toolUse('a'), toolResult('a', '', true), toolUse('b'), toolResult('b', ACK), success()])).toEqual({ count: 1, messages: ['Structured output was rejected.'] });
    // Exhaustion: retries equal the attempts; messages come from the is_error results.
    const exhausted = JSON.stringify({ type: 'result', subtype: 'error_max_structured_output_retries', is_error: true });
    expect(retriesOf([toolUse('a'), toolResult('a', 'bad one', true), toolUse('b'), toolResult('b', 'bad two', true), exhausted])).toEqual({ count: 2, messages: ['bad one', 'bad two'] });
    // The same tool_use repeated in the stream is one attempt; other tools never count.
    expect(retriesOf([toolUse('a'), toolUse('a'), toolResult('a', ACK), toolResult('other', 'x', true), success()])).toBeUndefined();
  });

  it('clamps the retry count and message list so validator bounds can never drop the telemetry', () => {
    const lines = Array.from({ length: 12_000 }, (_, index) => toolUse(`t${index}`));
    lines.push(JSON.stringify({ type: 'result', subtype: 'error_max_structured_output_retries', is_error: true, usage }));
    const telemetry = parseClaudeTelemetry(lines.join('\n'));
    expect(telemetry?.formatRetries?.count).toBe(10_000);
    expect(telemetry?.usage?.outputTokens).toBe(61);
    expect(isValidProviderTelemetry(telemetry)).toBe(true);
  });

  it('never fabricates metrics: absent, negative or non-numeric values are dropped', () => {
    expect(parseClaudeTelemetry(JSON.stringify({ type: 'result', subtype: 'success', is_error: false }))).toBeUndefined();
    expect(parseClaudeTelemetry('not json\n{"type":"result","total_cost_usd":-1,"duration_ms":"fast","usage":{"input_tokens":-3,"output_tokens":9}}')).toEqual({ usage: { outputTokens: 9 } });
  });
});

describe('Codex telemetry', () => {
  async function codexAdapter(): Promise<CodexCliAdapter> {
    const directory = await root();
    const executable = join(directory, 'codex-fixture');
    await writeFile(executable, `#!/bin/sh\nexec node "${codexFixture}" "$@"\n`, { mode: 0o700 });
    await chmod(executable, 0o700);
    return new CodexCliAdapter({ executable, tempRoot: directory, timeoutMs: 5_000 });
  }

  it('maps turn.completed usage and reports no cost', async () => {
    const { events, error } = await collect((await codexAdapter()).execute(request('__fixture_usage__'), new AbortController().signal));
    expect(error).toBeUndefined();
    const telemetry = telemetryOf(events);
    expect(telemetry?.usage).toEqual({ inputTokens: 1200, cachedInputTokens: 800, cacheWriteInputTokens: 50, outputTokens: 300, reasoningOutputTokens: 120 });
    expect(telemetry?.costUsd).toBeUndefined();
    expect(telemetry?.providerSessionId).toBe('fixture-thread');
    // Codex reports no duration: only the locally measured wall clock exists.
    expect(telemetry?.providerDurationMs).toBeUndefined();
    expect(telemetry?.wallClockMs).toBeGreaterThanOrEqual(0);
    const input = events.find(event => event.type === 'attempt-input');
    expect(input && input.type === 'attempt-input' ? input.prompt : '').toContain('__fixture_usage__');
  });

  it('sums usage across several turn.completed lines', async () => {
    const { events } = await collect((await codexAdapter()).execute(request('__fixture_two_turns__'), new AbortController().signal));
    expect(telemetryOf(events)?.usage).toEqual({ inputTokens: 150, outputTokens: 15, reasoningOutputTokens: 2 });
  });

  it('reports no usage when turn.completed omits it, and drops invalid values', async () => {
    const adapter = await codexAdapter();
    const missing = telemetryOf((await collect(adapter.execute({ ...request('plain'), runId: 'run-a' }, new AbortController().signal))).events);
    expect(missing?.usage).toBeUndefined();
    expect(missing).toBeDefined();
    expect(missing?.wallClockMs).toBeGreaterThanOrEqual(0);
    const partial = telemetryOf((await collect(adapter.execute({ ...request('__fixture_bad_usage__'), runId: 'run-b' }, new AbortController().signal))).events);
    expect(partial?.usage).toEqual({ outputTokens: 7 });
  });
});

describe('MiniMax telemetry', () => {
  const body = (extra: Record<string, unknown>) => JSON.stringify({ choices: [{ message: { content: JSON.stringify({ operations: [], summary: 'ok' }) } }], ...extra });
  const adapter = (response: string) => new MiniMaxAdapter({ model: 'MiniMax-M2.7', effort: 'default', credential: 'k', fetcher: async () => new Response(response) });

  it('maps OpenAI-compatible usage when present and sends the exact message as the prompt', async () => {
    const { events } = await collect(adapter(body({ usage: { prompt_tokens: 100, completion_tokens: 40, prompt_tokens_details: { cached_tokens: 64 }, completion_tokens_details: { reasoning_tokens: 12 } } })).execute(request(), new AbortController().signal));
    expect(telemetryOf(events)?.usage).toEqual({ inputTokens: 100, outputTokens: 40, cachedInputTokens: 64, reasoningOutputTokens: 12 });
    const input = events.find(event => event.type === 'attempt-input');
    expect(input && input.type === 'attempt-input' ? input.prompt : '').toContain('The required response schema is:');
  });

  it('emits no usage when the response has none', async () => {
    const { events } = await collect(adapter(body({})).execute(request(), new AbortController().signal));
    const telemetry = telemetryOf(events);
    expect(telemetry?.usage).toBeUndefined();
    expect(telemetry?.providerDurationMs).toBeUndefined();
    expect(telemetry?.wallClockMs).toBeGreaterThanOrEqual(0);
  });
});
