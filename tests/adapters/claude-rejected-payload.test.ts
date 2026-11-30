import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ClaudeCodeAdapter } from '../../src/adapters/providers/claude-code-adapter.js';
import { MAX_PAYLOAD_CAPTURE_BYTES, parseClaudeTelemetry } from '../../src/adapters/providers/claude-telemetry.js';
import { isValidProviderTelemetry } from '../../src/domain/run-record.js';
import type { CodingAgentEvent, CodingAgentRequest, ProviderTelemetry } from '../../src/domain/types.js';

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))); });

// Trimmed from a real claude-haiku-5-5 stream (Faro Andino page, strict schema): one 27 KB StructuredOutput input that closes
// its root early (Expecting ',' delimiter), then a minimal accepted retry. Deltas are re-chunked at 4 KiB.
const fixtureLines = (await readFile(join(process.cwd(), 'tests', 'adapters', 'fixtures', 'claude-rejected-stream.jsonl'), 'utf8')).trimEnd().split('\n');
const REJECTED_ID = 'toolu_01SBqzK5ZZaxQNnkUbUZgnwe';

const streamEvent = (event: Record<string, unknown>) => JSON.stringify({ type: 'stream_event', event });
const startBlock = (id: string, index = 1) => streamEvent({ type: 'content_block_start', index, content_block: { type: 'tool_use', id, name: 'StructuredOutput', input: {} } });
const delta = (partial: string, index = 1) => streamEvent({ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: partial } });
const messageStart = () => streamEvent({ type: 'message_start', message: { id: 'm', role: 'assistant', content: [] } });
const toolUse = (id: string) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'StructuredOutput', input: {} }] } });
const toolResult = (id: string, content: string, isError = true) => JSON.stringify({ type: 'user', message: { role: 'user', content: [{ tool_use_id: id, type: 'tool_result', content, ...(isError ? { is_error: true } : {}) }] } });
const attempt = (id: string, payload: string, rejection: string) => [messageStart(), startBlock(id), delta(payload.slice(0, 10)), delta(payload.slice(10)), toolUse(id), toolResult(id, rejection)];
const success = JSON.stringify({ type: 'result', subtype: 'success', is_error: false, structured_output: { operations: [], summary: 'ok' } });

function fixturePayload(): string {
  let raw = '';
  for (const line of fixtureLines) {
    const event = JSON.parse(line) as { type: string; event?: { type: string; index?: number; delta?: { partial_json?: string } } };
    if (event.type === 'stream_event' && event.event?.type === 'content_block_delta' && event.event.index === 0) raw += event.event.delta?.partial_json ?? '';
  }
  return raw;
}

describe('Claude rejected payload diagnostics', () => {
  it('records bounded diagnostics for a real rejected payload that closed its root early', () => {
    const raw = fixturePayload();
    const telemetry = parseClaudeTelemetry(fixtureLines.join('\n'));
    const retries = telemetry?.formatRetries;
    expect(retries?.count).toBe(1);
    expect(retries?.messages[0]).toMatch(/could not be parsed as JSON/);
    expect(retries?.payloads).toHaveLength(1);
    const [diagnostic] = retries!.payloads!;
    expect(diagnostic!.bytes).toBe(Buffer.byteLength(raw));
    expect(diagnostic!.bytes).toBeGreaterThan(25_000);
    expect(diagnostic!.error).toMatch(/position \d+/);
    expect(diagnostic!.position).toBeGreaterThan(1_000);
    expect(diagnostic!.position).toBeLessThan(raw.length);
    expect(diagnostic!.context.length).toBeLessThanOrEqual(240);
    expect(diagnostic!.context).toContain(raw.slice(diagnostic!.position! - 20, diagnostic!.position! + 20));
    expect(diagnostic!.tail).toBe(raw.slice(-160));
    expect(diagnostic!.tail.length).toBeLessThanOrEqual(160);
    // The full payload is never stored.
    expect(JSON.stringify(telemetry).length).toBeLessThan(3_000);
    expect(isValidProviderTelemetry(telemetry)).toBe(true);
    expect(JSON.stringify(telemetry)).not.toContain(REJECTED_ID);
  });

  it('keeps the existing message-only shape when the stream carries no partial messages', () => {
    const lines = [toolUse('a'), toolResult('a', 'bad'), toolUse('b'), toolResult('b', 'Structured output provided successfully', false), success];
    expect(parseClaudeTelemetry(lines.join('\n'))?.formatRetries).toEqual({ count: 1, messages: ['bad'] });
  });

  it('accumulates deltas per tool_use id and ignores interleaved thinking and other blocks', () => {
    const lines = [
      messageStart(),
      streamEvent({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } }),
      streamEvent({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'not a payload' } }),
      startBlock('a'), delta('{"operations": [', 1), delta('{"x":1}}', 1),
      toolUse('a'), toolResult('a', 'rejected'),
      ...attempt('b', '{"operations":[]}', 'Structured output provided successfully').slice(0, 5), toolResult('b', 'Structured output provided successfully', false), success,
    ];
    const payloads = parseClaudeTelemetry(lines.join('\n'))?.formatRetries?.payloads;
    expect(payloads).toHaveLength(1);
    expect(payloads![0]).toMatchObject({ bytes: 24, tail: '{"operations": [{"x":1}}' });
    expect(payloads![0]!.error).toMatch(/position/);
  });

  it('reports a payload that parsed as JSON but was rejected, without an error position', () => {
    const lines = [...attempt('a', '{"operations":[],"summary":"s"}', 'schema mismatch at operations[0]'), ...attempt('b', '{"operations":[]}', 'ok').slice(0, 4), toolUse('b'), toolResult('b', 'Structured output provided successfully', false), success];
    const [payload] = parseClaudeTelemetry(lines.join('\n'))!.formatRetries!.payloads!;
    expect(payload).toMatchObject({ bytes: 31, tail: '{"operations":[],"summary":"s"}' });
    expect(payload!.error).toBe('Payload is valid JSON but was rejected: schema mismatch at operations[0]');
    expect(payload!.position).toBeUndefined();
  });

  it('stops accumulating a block above 2 MiB and still reports its true size', () => {
    const chunk = 'a'.repeat(1024 * 1024);
    const lines = [messageStart(), startBlock('big'), delta('{"s":"'), delta(chunk), delta(chunk), delta(chunk), toolUse('big'), toolResult('big', 'too large'), ...attempt('ok', '{}', 'ok').slice(0, 4), toolUse('ok'), toolResult('ok', 'Structured output provided successfully', false), success];
    const [payload] = parseClaudeTelemetry(lines.join('\n'))!.formatRetries!.payloads!;
    expect(payload!.bytes).toBe(3 * 1024 * 1024 + 6);
    expect(payload!.bytes).toBeGreaterThan(MAX_PAYLOAD_CAPTURE_BYTES);
    expect(payload!.error).toMatch(/capture limit/);
    expect(payload!.context.length).toBeLessThanOrEqual(240);
    expect(isValidProviderTelemetry({ formatRetries: { count: 1, messages: ['x'], payloads: [payload] } })).toBe(true);
  });

  it('keeps at most ten payload diagnostics', () => {
    const lines = Array.from({ length: 12 }, (_, index) => attempt(`t${index}`, '{"a":', 'bad').join('\n'));
    lines.push(success);
    const retries = parseClaudeTelemetry(lines.join('\n'))!.formatRetries!;
    expect(retries.messages).toHaveLength(10);
    expect(retries.payloads).toHaveLength(10);
    expect(isValidProviderTelemetry(parseClaudeTelemetry(lines.join('\n')))).toBe(true);
  });

  it('validates payload diagnostic bounds in persisted telemetry', () => {
    const good = { bytes: 10, error: 'e', position: 3, context: 'c'.repeat(240), tail: 't'.repeat(160) };
    const telemetry = (payloads: unknown) => ({ formatRetries: { count: 1, messages: ['m'], payloads } }) as unknown as ProviderTelemetry;
    expect(isValidProviderTelemetry(telemetry([good]))).toBe(true);
    expect(isValidProviderTelemetry(telemetry([{ ...good, context: 'c'.repeat(241) }]))).toBe(false);
    expect(isValidProviderTelemetry(telemetry([{ ...good, tail: 't'.repeat(161) }]))).toBe(false);
    expect(isValidProviderTelemetry(telemetry([{ ...good, error: 'e'.repeat(501) }]))).toBe(false);
    expect(isValidProviderTelemetry(telemetry([{ ...good, position: -1 }]))).toBe(false);
    expect(isValidProviderTelemetry(telemetry([{ ...good, raw: '{}' }]))).toBe(false);
    expect(isValidProviderTelemetry(telemetry(Array.from({ length: 11 }, () => good)))).toBe(false);
    expect(isValidProviderTelemetry(telemetry('x'))).toBe(false);
  });

  it('streams with --include-partial-messages and surfaces the diagnostics from the adapter', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'pudly-partial-'));
    roots.push(directory);
    const executable = join(directory, 'claude-fixture.mjs');
    const argvPath = join(directory, 'argv.json');
    await writeFile(executable, `#!/usr/bin/env node
import { writeFile } from 'node:fs/promises';
for await (const chunk of process.stdin);
await writeFile(${JSON.stringify(argvPath)}, JSON.stringify(process.argv.slice(2)));
for (const line of ${JSON.stringify(fixtureLines)}) process.stdout.write(line + '\\n');
`, { mode: 0o700 });
    await chmod(executable, 0o700);
    const adapter = new ClaudeCodeAdapter({ executable, tempRoot: directory, model: 'haiku', effort: 'low', authSource: 'claude-subscription', timeoutMs: 10_000 });
    const request: CodingAgentRequest = { runId: 'run-partial', documentId: 'doc', baseRevision: 0, prompt: 'Build a hero section.', selectedNodeIds: [], documentFragment: { documentId: 'doc', revision: 0, nodes: {}, tokens: {}, components: {} }, resolvedContext: [], operationCapabilities: ['node.create'] };
    const events: CodingAgentEvent[] = [];
    for await (const event of adapter.execute(request, new AbortController().signal)) events.push(event);
    expect(JSON.parse(await readFile(argvPath, 'utf8'))).toContain('--include-partial-messages');
    const telemetry = events.find(event => event.type === 'telemetry')?.telemetry;
    expect(telemetry?.formatRetries?.payloads).toHaveLength(1);
    expect(events.at(-1)).toMatchObject({ type: 'response', response: { summary: 'Second attempt' } });
  });
});
