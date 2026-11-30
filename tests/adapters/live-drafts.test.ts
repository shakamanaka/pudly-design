import { EventEmitter } from 'node:events';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createClaudeDraftReader } from '../../src/adapters/providers/draft-tracker';
import { CodexCliAdapter, resetAppServerIsolationCache } from '../../src/adapters/codex/codex-cli-adapter';
import { createIsolatedCodexHome } from '../../src/adapters/codex/isolated-home';
import type { AppServerChild, AppServerSpawn } from '../../src/adapters/codex/app-server-transport';
import type { CodingAgentEvent, CodingAgentRequest, OperationType } from '../../src/domain/types';

const caps: OperationType[] = ['node.create', 'node.delete', 'node.move', 'property.set', 'layout.set', 'style.set'];
const payload = JSON.parse(await readFile(join(process.cwd(), 'tests/adapters/fixtures/stream-2-payload.json'), 'utf8')) as { operations: unknown[]; summary: string };
const roots: string[] = [];
async function temp(): Promise<string> { const dir = await mkdtemp(join(tmpdir(), 'pudly-live-test-')); roots.push(dir); return dir; }
afterEach(async () => { await Promise.all(roots.splice(0).map(dir => rm(dir, { recursive: true, force: true }))); resetAppServerIsolationCache(); });

async function execFixture(root: string): Promise<string> {
  const executable = join(root, 'codex-fixture');
  await writeFile(executable, `#!/bin/sh\nexec node "${join(process.cwd(), 'tests', 'adapters', 'fixtures', 'codex-cli-fixture.mjs')}" "$@"\n`, { mode: 0o700 });
  await chmod(executable, 0o700);
  return executable;
}
function chunks(text: string, size: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
  return out;
}
function claudeStream(attempts: unknown[]): string {
  const lines: unknown[] = [];
  for (const body of attempts) {
    lines.push({ type: 'stream_event', event: { type: 'message_start' } });
    lines.push({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } });
    lines.push({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '{"operations":[1]}' } } });
    lines.push({ type: 'stream_event', event: { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: `t${lines.length}`, name: 'StructuredOutput' } } });
    for (const part of chunks(typeof body === 'string' ? body : JSON.stringify(body), 37)) lines.push({ type: 'stream_event', event: { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: part } } });
    lines.push({ type: 'stream_event', event: { type: 'content_block_stop', index: 1 } });
  }
  return `${lines.map(line => JSON.stringify(line)).join('\n')}\n`;
}

describe('Claude draft reader', () => {
  it('emits normalized drafts per StructuredOutput block, with a reset when a retry block starts', () => {
    const first = { operations: payload.operations.slice(0, 3), summary: 'a' };
    const text = claudeStream([first, payload]);
    const reader = createClaudeDraftReader('run1', caps);
    const events = [];
    for (const piece of chunks(text, 53)) events.push(...reader.feed(piece));
    const drafts = events.filter(event => event.type === 'operation-draft');
    expect(drafts.slice(0, 3).map(event => [event.providerAttempt, event.index])).toEqual([[0, 0], [0, 1], [0, 2]]);
    const resetAt = events.findIndex(event => event.type === 'draft-reset');
    expect(events[resetAt]).toMatchObject({ providerAttempt: 1, reason: 'provider-retry' });
    const after = events.slice(resetAt + 1);
    expect(after.every(event => event.type === 'operation-draft' && event.providerAttempt === 1)).toBe(true);
    expect(after).toHaveLength(payload.operations.length);
    expect(after[0]).toMatchObject({ index: 0, operation: { type: 'node.create' } });
    expect(events.filter(event => event.type === 'draft-broken')).toHaveLength(0);
  });

  it('marks a provider attempt broken once and stops drafting it', () => {
    const bad = { operations: [payload.operations[0], { type: 'node.create', nope: true }, payload.operations[1]], summary: 'x' };
    const reader = createClaudeDraftReader('run1', caps);
    const events = chunks(claudeStream([bad]), 41).flatMap(piece => reader.feed(piece));
    expect(events.filter(event => event.type === 'operation-draft')).toHaveLength(1);
    expect(events.filter(event => event.type === 'draft-broken')).toHaveLength(1);
  });

  it('ignores blocks that are not StructuredOutput and malformed lines', () => {
    const reader = createClaudeDraftReader('run1', caps);
    expect(reader.feed('not json\n{"type":"assistant"}\n')).toEqual([]);
  });
});

describe('isolated Codex home auth sync-back', () => {
  async function homes() {
    const root = await temp();
    const real = join(root, 'real');
    await mkdir(real, { recursive: true });
    await writeFile(join(real, 'auth.json'), JSON.stringify({ tokens: { refresh_token: 'r1' }, last_refresh: '2026-01-01T00:00:00Z' }), { mode: 0o600 });
    await chmod(join(real, 'auth.json'), 0o600);
    return { root, real, isolated: join(root, 'iso') };
  }

  it('copies auth.json with no other files, and leaves the real file alone when nothing changed', async () => {
    const { real, isolated } = await homes();
    const home = await createIsolatedCodexHome(isolated, real);
    expect(await readdir(isolated)).toEqual(['auth.json']);
    const before = await readFile(join(real, 'auth.json'), 'utf8');
    expect(await home.dispose()).toBe('unchanged');
    expect(await readFile(join(real, 'auth.json'), 'utf8')).toBe(before);
    await expect(stat(isolated)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('writes a rotated token back atomically with the original permissions, then deletes the copy', async () => {
    const { real, isolated } = await homes();
    const home = await createIsolatedCodexHome(isolated, real);
    const rotated = JSON.stringify({ tokens: { refresh_token: 'r2' }, last_refresh: '2026-02-01T00:00:00Z' });
    await writeFile(join(isolated, 'auth.json'), rotated);
    expect(await home.dispose()).toBe('synced');
    expect(await readFile(join(real, 'auth.json'), 'utf8')).toBe(rotated);
    expect((await stat(join(real, 'auth.json'))).mode & 0o777).toBe(0o600);
    expect((await readdir(real)).filter(name => name.includes('.tmp'))).toEqual([]);
    await expect(stat(isolated)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('never writes back a corrupt copy', async () => {
    const { real, isolated } = await homes();
    const before = await readFile(join(real, 'auth.json'), 'utf8');
    const home = await createIsolatedCodexHome(isolated, real);
    await writeFile(join(isolated, 'auth.json'), '{"tokens": {');
    expect(await home.dispose()).toBe('unchanged');
    expect(await readFile(join(real, 'auth.json'), 'utf8')).toBe(before);
  });

  it('keeps the real file and reports a conflict when both sides changed (even without last_refresh)', async () => {
    const { real, isolated } = await homes();
    const home = await createIsolatedCodexHome(isolated, real);
    await writeFile(join(isolated, 'auth.json'), JSON.stringify({ tokens: { refresh_token: 'r2' }, last_refresh: '2026-02-01T00:00:00Z' }));
    const newer = JSON.stringify({ tokens: { refresh_token: 'r3' } });
    await writeFile(join(real, 'auth.json'), newer);
    expect(await home.dispose()).toBe('conflict');
    expect(await readFile(join(real, 'auth.json'), 'utf8')).toBe(newer);
  });
});

type Msg = { id?: number; method?: string; params?: Record<string, unknown> };
class FakeChild extends EventEmitter implements AppServerChild {
  pid = undefined;
  private out = new EventEmitter();
  stdout = { on: (e: 'data', l: (c: string) => void) => this.out.on(e, l) };
  stderr = null;
  stdin = { write: (chunk: string) => { for (const line of chunk.split('\n').filter(Boolean)) { const msg = JSON.parse(line) as Msg; queueMicrotask(() => this.handler(msg, this)); } } };
  constructor(private handler: (msg: Msg, child: FakeChild) => void) { super(); }
  send(value: unknown) { this.out.emit('data', `${JSON.stringify(value)}\n`); }
  respond(id: number | undefined, result: unknown) { this.send({ id, result }); }
  notify(method: string, params: Record<string, unknown>) { this.send({ method, params }); }
  kill() { queueMicrotask(() => this.emit('close', null)); return true; }
}

const usage = { total: { totalTokens: 30, inputTokens: 10, cachedInputTokens: 4, cacheWriteInputTokens: 0, outputTokens: 20, reasoningOutputTokens: 5 }, last: { totalTokens: 30, inputTokens: 10, cachedInputTokens: 4, cacheWriteInputTokens: 0, outputTokens: 20, reasoningOutputTokens: 5 }, modelContextWindow: 1000 };

function appServer(script: (child: FakeChild, env: NodeJS.ProcessEnv) => void): { spawn: AppServerSpawn; envs: NodeJS.ProcessEnv[] } {
  const envs: NodeJS.ProcessEnv[] = [];
  const spawn: AppServerSpawn = (_command, _args, options) => {
    envs.push(options.env);
    return new FakeChild((msg, child) => {
      if (msg.method === 'initialize') child.respond(msg.id, {});
      else if (msg.method === 'thread/start') child.respond(msg.id, { thread: { id: 'thr-live' } });
      else if (msg.method === 'turn/start') { child.respond(msg.id, { turn: { id: 'turn-1' } }); script(child, options.env); }
      else if (msg.method === 'turn/interrupt') child.respond(msg.id, {});
    });
  };
  return { spawn, envs };
}

function request(): CodingAgentRequest {
  return { runId: 'run_live', documentId: 'doc', baseRevision: 0, prompt: 'Make a page.', selectedNodeIds: [], documentFragment: { documentId: 'doc', revision: 0, nodes: {}, tokens: {}, components: {} }, resolvedContext: [], operationCapabilities: caps };
}
async function collect(iter: AsyncIterable<CodingAgentEvent>, signal?: AbortSignal) {
  const events: CodingAgentEvent[] = [];
  let error: unknown;
  try { for await (const event of iter) events.push(event); } catch (caught) { error = caught; }
  void signal;
  return { events, error };
}
async function liveSetup(script: (child: FakeChild, env: NodeJS.ProcessEnv) => void, extra: Partial<ConstructorParameters<typeof CodexCliAdapter>[0]> = {}) {
  const root = await temp();
  const realHome = join(root, 'real-codex');
  await mkdir(realHome, { recursive: true });
  const original = JSON.stringify({ tokens: { refresh_token: 'old' }, last_refresh: '2026-01-01T00:00:00Z' });
  await writeFile(join(realHome, 'auth.json'), original, { mode: 0o600 });
  const server = appServer(script);
  const adapter = new CodexCliAdapter({ live: true, extraDisabledFeatures: [], sourceCodexHome: realHome, tempRoot: root, appServerSpawn: server.spawn, verifyAppServerIsolation: async () => true, ...extra });
  return { root, realHome, original, adapter, ...server };
}

describe('CodexCliAdapter app-server path', () => {
  it('streams drafts from agent-message deltas, keeps the final text authoritative, and syncs a rotated token back', async () => {
    const text = JSON.stringify(payload);
    const { adapter, realHome, envs, root } = await liveSetup(async (child, env) => {
      const rotated = JSON.stringify({ tokens: { refresh_token: 'rotated' }, last_refresh: '2026-02-01T00:00:00Z' });
      await writeFile(join(env.CODEX_HOME!, 'auth.json'), rotated);
      child.notify('turn/started', { turn: { id: 'turn-1' } });
      for (const part of chunks(text, 400)) child.notify('item/agentMessage/delta', { itemId: 'm', delta: part });
      child.notify('thread/tokenUsage/updated', { threadId: 'thr-live', turnId: 'turn-1', tokenUsage: usage });
      child.notify('item/completed', { item: { type: 'agentMessage', id: 'm', text } });
      child.notify('turn/completed', { turn: { id: 'turn-1', status: 'completed' } });
    });
    expect(adapter.liveDrafts).toBe(true);
    const { events, error } = await collect(adapter.execute(request(), new AbortController().signal));
    expect(error).toBeUndefined();
    expect(envs[0]!.CODEX_HOME).toContain('codex-home');
    expect(envs[0]!.CODEX_HOME).not.toBe(realHome);
    expect(events.filter(event => event.type === 'operation-draft')).toHaveLength(payload.operations.length);
    const response = events.find(event => event.type === 'response');
    expect(response && response.type === 'response' && response.response.operations).toHaveLength(payload.operations.length);
    const telemetry = events.find(event => event.type === 'telemetry');
    expect(telemetry).toMatchObject({ telemetry: { providerSessionId: 'thr-live', usage: { inputTokens: 10, outputTokens: 20, reasoningOutputTokens: 5 } } });
    expect(events.some(event => event.type === 'attempt-input')).toBe(true);
    expect(JSON.parse(await readFile(join(realHome, 'auth.json'), 'utf8')).tokens.refresh_token).toBe('rotated');
    expect((await readdir(root)).filter(name => name.startsWith('pudly-codex-live-'))).toEqual([]);
  });

  it('syncs the token back and removes the isolated home when the run is cancelled', async () => {
    const controller = new AbortController();
    const { adapter, realHome, root } = await liveSetup(async (child, env) => {
      await writeFile(join(env.CODEX_HOME!, 'auth.json'), JSON.stringify({ tokens: { refresh_token: 'rotated-cancel' }, last_refresh: '2026-02-01T00:00:00Z' }));
      child.notify('turn/started', { turn: { id: 'turn-1' } });
      child.notify('item/agentMessage/delta', { itemId: 'm', delta: '{"operations":[' });
      setTimeout(() => controller.abort(), 20);
    });
    const { events, error } = await collect(adapter.execute(request(), controller.signal));
    expect(error).toBeUndefined();
    expect(events.some(event => event.type === 'state' && event.state === 'CANCELLED')).toBe(true);
    expect(JSON.parse(await readFile(join(realHome, 'auth.json'), 'utf8')).tokens.refresh_token).toBe('rotated-cancel');
    expect((await readdir(root)).filter(name => name.startsWith('pudly-codex-live-'))).toEqual([]);
  });

  it('syncs the token back when the turn fails', async () => {
    const { adapter, realHome } = await liveSetup(async (child, env) => {
      await writeFile(join(env.CODEX_HOME!, 'auth.json'), JSON.stringify({ tokens: { refresh_token: 'rotated-fail' }, last_refresh: '2026-02-01T00:00:00Z' }));
      child.notify('item/agentMessage/delta', { itemId: 'm', delta: '{"operations":[' });
      child.notify('turn/completed', { turn: { id: 'turn-1', status: 'failed', error: { message: 'boom' } } });
    });
    const { events, error } = await collect(adapter.execute(request(), new AbortController().signal));
    expect(error).toMatchObject({ code: 'codex.turn_failed' });
    expect(events.some(event => event.type === 'state' && event.state === 'FAILED')).toBe(true);
    expect(JSON.parse(await readFile(join(realHome, 'auth.json'), 'utf8')).tokens.refresh_token).toBe('rotated-fail');
  });

  it('never runs the app-server when isolation cannot be verified; liveDrafts turns off and exec is used', async () => {
    const root = await temp();
    const realHome = join(root, 'real');
    await mkdir(realHome, { recursive: true });
    await writeFile(join(realHome, 'auth.json'), '{}');
    let spawned = 0;
    const adapter = new CodexCliAdapter({
      live: true, extraDisabledFeatures: [], sourceCodexHome: realHome, tempRoot: root, verifyAppServerIsolation: async () => false,
      appServerSpawn: () => { spawned += 1; throw new Error('must not start'); },
      executable: await execFixture(root),
    });
    expect(adapter.liveDrafts).toBe(true);
    const { events } = await collect(adapter.execute(request(), new AbortController().signal));
    expect(spawned).toBe(0);
    expect(adapter.liveDrafts).toBe(false);
    expect(events.some(event => event.type === 'operation-draft')).toBe(false);
    expect(events.some(event => event.type === 'response')).toBe(true);
  });

  it('falls back to exec when the transport cannot start', async () => {
    const root = await temp();
    const realHome = join(root, 'real');
    await mkdir(realHome, { recursive: true });
    await writeFile(join(realHome, 'auth.json'), '{}');
    const adapter = new CodexCliAdapter({
      live: true, extraDisabledFeatures: [], sourceCodexHome: realHome, tempRoot: root, verifyAppServerIsolation: async () => true,
      appServerSpawn: () => { throw new Error('no such binary'); },
      executable: await execFixture(root),
    });
    const { events, error } = await collect(adapter.execute(request(), new AbortController().signal));
    expect(error).toBeUndefined();
    expect(events.some(event => event.type === 'response')).toBe(true);
    expect(await readdir(realHome)).toEqual(['auth.json']);
  });

  it('is off when disabled', () => {
    expect(new CodexCliAdapter({ live: false }).liveDrafts).toBe(false);
  });
});
