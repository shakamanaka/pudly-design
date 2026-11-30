import { EventEmitter } from 'node:events';
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ClaudeCodeAdapter } from '../../src/adapters/providers/claude-code-adapter';
import { runCliTransport } from '../../src/adapters/providers/cli-transport';
import { CODEX_DEVELOPER_INSTRUCTIONS, CodexCliAdapter, resetAppServerIsolationCache } from '../../src/adapters/codex/codex-cli-adapter';
import { createIsolatedCodexHome, sweepStaleIsolatedHomes, ISOLATED_HOME_PREFIX } from '../../src/adapters/codex/isolated-home';
import { appServerIsolationArgs, createAppServerTransport, type AppServerChild, type AppServerSpawn } from '../../src/adapters/codex/app-server-transport';
import type { CodingAgentEvent, CodingAgentRequest, OperationType } from '../../src/domain/types';

const caps: OperationType[] = ['node.create', 'node.delete', 'node.move', 'property.set', 'layout.set', 'style.set'];
const payload = JSON.parse(await readFile(join(process.cwd(), 'tests/adapters/fixtures/stream-2-payload.json'), 'utf8')) as { operations: unknown[]; summary: string };
const roots: string[] = [];
async function temp(): Promise<string> { const dir = await mkdtemp(join(tmpdir(), 'pudly-hard-test-')); roots.push(dir); return dir; }
afterEach(async () => { await Promise.all(roots.splice(0).map(dir => rm(dir, { recursive: true, force: true }))); resetAppServerIsolationCache(); });

function request(runId = 'run_hard'): CodingAgentRequest {
  return { runId, documentId: 'doc', baseRevision: 0, prompt: 'Make a page.', selectedNodeIds: [], documentFragment: { documentId: 'doc', revision: 0, nodes: {}, tokens: {}, components: {} }, resolvedContext: [], operationCapabilities: caps };
}
async function collect(iter: AsyncIterable<CodingAgentEvent>) {
  const events: CodingAgentEvent[] = [];
  let error: unknown;
  try { for await (const event of iter) events.push(event); } catch (caught) { error = caught; }
  return { events, error };
}

describe('Claude partial-message stream and the output cap', () => {
  it('streams more than 3 MB of partial-message envelopes (with a provider retry) without hitting the 1 MiB cap', async () => {
    const dir = await temp();
    const executable = join(dir, 'claude-fixture.mjs');
    const finalOps = payload.operations.slice(0, 3);
    await writeFile(executable, `#!/usr/bin/env node
for await (const chunk of process.stdin);
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const ev = (event) => out({ type: 'stream_event', event });
const attempt = (id, head, fill, tail) => {
  ev({ type: 'message_start', message: { id: 'm', role: 'assistant', content: [] } });
  ev({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id, name: 'StructuredOutput', input: {} } });
  const send = (partial) => ev({ type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: partial } });
  send(head);
  for (let i = 0; i < fill; i += 1) send('x'.repeat(60));
  send(tail);
  out({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'StructuredOutput', input: {} }] } });
};
attempt('a', '{"operations":[],"summary":"', 14000, '"}');
out({ type: 'user', message: { role: 'user', content: [{ tool_use_id: 'a', type: 'tool_result', content: 'rejected: bad', is_error: true }] } });
const ops = ${JSON.stringify(finalOps)};
attempt('b', '{"operations":' + JSON.stringify(ops).slice(0, -1), 0, '],"summary":"ok"}');
out({ type: 'result', subtype: 'success', is_error: false, structured_output: { operations: ops, summary: 'ok' }, usage: { input_tokens: 1, output_tokens: 2 } });
`, { mode: 0o700 });
    await chmod(executable, 0o700);
    const adapter = new ClaudeCodeAdapter({ executable, tempRoot: dir, model: 'haiku', effort: 'low', authSource: 'claude-subscription', timeoutMs: 60_000 });
    const { events, error } = await collect(adapter.execute(request(), new AbortController().signal));
    expect(error).toBeUndefined();
    const response = events.find(event => event.type === 'response');
    expect(response && response.type === 'response' && response.response.operations).toHaveLength(3);
    expect(events.filter(event => event.type === 'draft-reset')).toHaveLength(1);
    expect(events.filter(event => event.type === 'operation-draft')).toHaveLength(3);
    const telemetry = events.find(event => event.type === 'telemetry');
    expect(telemetry && telemetry.type === 'telemetry' && telemetry.telemetry.formatRetries?.count).toBe(1);
    expect(telemetry && telemetry.type === 'telemetry' && telemetry.telemetry.formatRetries?.payloads?.[0]?.bytes).toBeGreaterThan(800_000);
  }, 30_000);

  it('counts only retained lines against the cap, and bounds streamed-only bytes separately', async () => {
    const dir = await temp();
    const script = `for (let i = 0; i < 200; i += 1) process.stdout.write('S'.repeat(1000) + '\\n'); process.stdout.write('kept\\n');`;
    const run = (options: { maxStreamedBytes?: number }) => runCliTransport({
      executable: process.execPath, args: ['-e', script], prompt: '', env: process.env, cwd: dir, signal: new AbortController().signal, handle: { cancelRequested: false },
      options: { maxOutputBytes: 1000, ...options },
      onLine: line => line.startsWith('S'),
    });
    const ok = await run({});
    expect(ok?.stdout).toBe('kept\n');
    await expect(run({ maxStreamedBytes: 50_000 })).rejects.toMatchObject({ code: 'agent.output_too_large' });
  });
});

describe('UTF-8 split across chunks', () => {
  it('cli-transport decodes a multibyte character written in two chunks', async () => {
    const dir = await temp();
    const script = `process.stdout.write(Buffer.from([0x68, 0xe2, 0x82])); setTimeout(() => process.stdout.write(Buffer.from([0xac, 0x0a])), 60);`;
    const seen: string[] = [];
    const result = await runCliTransport({
      executable: process.execPath, args: ['-e', script], prompt: '', env: process.env, cwd: dir, signal: new AbortController().signal, handle: { cancelRequested: false },
      onLine: line => { seen.push(line); return false; },
    });
    expect(result?.stdout).toBe('h€\n');
    expect(seen).toEqual(['h€']);
  });

  it('app-server transport decodes a multibyte character split across stdout chunks', async () => {
    type Msg = { id?: number; method?: string };
    class Child extends EventEmitter implements AppServerChild {
      pid = undefined;
      private out = new EventEmitter();
      stdout = { on: (e: 'data', l: (c: Buffer) => void) => this.out.on(e, l) };
      stderr = null;
      stdin = { write: (chunk: string) => { for (const line of chunk.split('\n').filter(Boolean)) { const msg = JSON.parse(line) as Msg; queueMicrotask(() => this.handle(msg)); } } };
      raw(buf: Buffer) { this.out.emit('data', buf); }
      line(value: unknown) { this.raw(Buffer.from(`${JSON.stringify(value)}\n`)); }
      handle(msg: Msg) {
        if (msg.method === 'initialize') this.line({ id: msg.id, result: {} });
        else if (msg.method === 'thread/start') this.line({ id: msg.id, result: { thread: { id: 't' } } });
        else if (msg.method === 'turn/start') {
          this.line({ id: msg.id, result: { turn: { id: 'u' } } });
          const bytes = Buffer.from(`${JSON.stringify({ method: 'item/agentMessage/delta', params: { itemId: 'm', delta: 'caf€ 😀' } })}\n`);
          const cut = bytes.indexOf(0xe2) + 1; // inside the 3-byte euro sign
          this.raw(bytes.subarray(0, cut));
          setTimeout(() => {
            this.raw(bytes.subarray(cut));
            this.line({ method: 'item/completed', params: { item: { type: 'agentMessage', text: 'caf€ 😀' } } });
            this.line({ method: 'turn/completed', params: { turn: { id: 'u', status: 'completed' } } });
          }, 20);
        }
      }
      kill() { queueMicrotask(() => this.emit('close', null)); return true; }
    }
    const transport = createAppServerTransport({ spawn: () => new Child() });
    const deltas: string[] = [];
    let final = '';
    for await (const event of transport.runTurn({ prompt: 'p', schema: {}, model: 'm', cwd: '/tmp', timeoutMs: 5000 })) {
      if (event.type === 'delta') deltas.push(event.text);
      if (event.type === 'final') final = event.text;
    }
    expect(deltas.join('')).toBe('caf€ 😀');
    expect(final).toBe('caf€ 😀');
  });
});

describe('isolated home hardening', () => {
  async function homes() {
    const root = await temp();
    const real = join(root, 'real');
    await mkdir(real, { recursive: true });
    const auth = JSON.stringify({ tokens: { refresh_token: 'r1' } });
    await writeFile(join(real, 'auth.json'), auth, { mode: 0o600 });
    return { root, real, auth, isolated: join(root, 'iso') };
  }

  it('keeps a symlinked auth.json a symlink and updates the file it points to', async () => {
    const { root, real, isolated } = await homes();
    const dotfiles = join(root, 'dotfiles');
    await mkdir(dotfiles);
    const target = join(dotfiles, 'auth.json');
    await writeFile(target, await readFile(join(real, 'auth.json'), 'utf8'), { mode: 0o600 });
    await rm(join(real, 'auth.json'));
    await symlink(target, join(real, 'auth.json'));
    const home = await createIsolatedCodexHome(isolated, real);
    const rotated = JSON.stringify({ tokens: { refresh_token: 'r2' } });
    await writeFile(join(isolated, 'auth.json'), rotated);
    expect(await home.dispose()).toBe('synced');
    expect((await lstat(join(real, 'auth.json'))).isSymbolicLink()).toBe(true);
    expect(await readFile(target, 'utf8')).toBe(rotated);
    expect((await readdir(dotfiles)).filter(name => name.includes('.tmp'))).toEqual([]);
  });

  it('makes the copied auth.json 0600', async () => {
    const { real, isolated } = await homes();
    await chmod(join(real, 'auth.json'), 0o644);
    const home = await createIsolatedCodexHome(isolated, real);
    expect((await stat(join(isolated, 'auth.json'))).mode & 0o777).toBe(0o600);
    await home.dispose();
  });

  it('sweeps only stale, prefixed directories, returning a newer valid token first', async () => {
    const { root, real } = await homes();
    await writeFile(join(real, 'auth.json'), JSON.stringify({ tokens: { refresh_token: 'old' }, last_refresh: '2026-01-01T00:00:00Z' }));
    const stale = join(root, `${ISOLATED_HOME_PREFIX}stale`);
    const fresh = join(root, `${ISOLATED_HOME_PREFIX}fresh`);
    const foreign = join(root, 'other-app-dir');
    for (const dir of [stale, fresh, foreign]) await mkdir(join(dir, 'codex-home'), { recursive: true });
    await writeFile(join(stale, 'codex-home', 'auth.json'), JSON.stringify({ tokens: { refresh_token: 'rotated' }, last_refresh: '2026-02-01T00:00:00Z' }));
    const longAgo = new Date(Date.now() - 3 * 3600_000);
    await utimes(stale, longAgo, longAgo);
    await utimes(foreign, longAgo, longAgo);
    expect(await sweepStaleIsolatedHomes(root, real)).toBe(1);
    await expect(stat(stale)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(stat(fresh)).resolves.toBeTruthy();
    await expect(stat(foreign)).resolves.toBeTruthy();
    expect(JSON.parse(await readFile(join(real, 'auth.json'), 'utf8')).tokens.refresh_token).toBe('rotated');
  });

  it('builds extra --disable flags only for the features it is given', () => {
    const args = appServerIsolationArgs(['hooks', 'browser_use']);
    expect(args.join(' ')).toContain('--disable hooks');
    expect(args.join(' ')).toContain('--disable browser_use');
    expect(args.join(' ')).not.toContain('computer_use');
  });
});

type Msg = { id?: number; method?: string; params?: Record<string, unknown> };
class FakeChild extends EventEmitter implements AppServerChild {
  pid = undefined;
  private out = new EventEmitter();
  stdout = { on: (e: 'data', l: (c: string) => void) => this.out.on(e, l) };
  stderr = null;
  stdin = { write: (chunk: string) => { for (const line of chunk.split('\n').filter(Boolean)) { const msg = JSON.parse(line) as Msg; queueMicrotask(() => this.handler(msg, this)); } } };
  onKill: (() => Promise<void>) | undefined;
  constructor(private handler: (msg: Msg, child: FakeChild) => void) { super(); }
  send(value: unknown) { this.out.emit('data', `${JSON.stringify(value)}\n`); }
  respond(id: number | undefined, result: unknown) { this.send({ id, result }); }
  notify(method: string, params: Record<string, unknown>) { this.send({ method, params }); }
  kill() { void (async () => { await this.onKill?.(); this.emit('close', null); })(); return true; }
}
async function execFixture(root: string, body = 'exec node "' + join(process.cwd(), 'tests', 'adapters', 'fixtures', 'codex-cli-fixture.mjs') + '" "$@"'): Promise<string> {
  const executable = join(root, 'codex-fixture');
  await writeFile(executable, `#!/bin/sh\n${body}\n`, { mode: 0o700 });
  await chmod(executable, 0o700);
  return executable;
}
async function setup(root: string) {
  const realHome = join(root, 'real-codex');
  await mkdir(realHome, { recursive: true });
  await writeFile(join(realHome, 'auth.json'), JSON.stringify({ tokens: { refresh_token: 'old' } }), { mode: 0o600 });
  return realHome;
}
const good = JSON.stringify(payload);
function happyServer(script?: (child: FakeChild, env: NodeJS.ProcessEnv) => void, captured?: string[][]): AppServerSpawn {
  return (_command, args, options) => {
    captured?.push(args);
    return new FakeChild((msg, child) => {
      if (msg.method === 'initialize') child.respond(msg.id, {});
      else if (msg.method === 'thread/start') child.respond(msg.id, { thread: { id: 'thr' } });
      else if (msg.method === 'turn/start') {
        child.respond(msg.id, { turn: { id: 'turn' } });
        script?.(child, options.env);
        child.notify('item/agentMessage/delta', { itemId: 'm', delta: good });
        child.notify('item/completed', { item: { type: 'agentMessage', text: good } });
        child.notify('turn/completed', { turn: { id: 'turn', status: 'completed' } });
      }
    });
  };
}

describe('Codex live path hardening', () => {
  it('does not cache a transient verification failure, but caches a positive one', async () => {
    const root = await temp();
    const realHome = await setup(root);
    let calls = 0;
    const make = () => new CodexCliAdapter({
      live: true, extraDisabledFeatures: [], sourceCodexHome: realHome, tempRoot: root, appServerSpawn: happyServer(),
      executable: 'codex-never-run',
      verifyAppServerIsolation: async () => { calls += 1; if (calls === 1) throw new Error('spawn failed'); return true; },
    });
    const adapter = make();
    // First run: verification throws -> this run needs exec (a missing executable then fails), liveDrafts stays advertised.
    await collect(adapter.execute(request('r1'), new AbortController().signal));
    expect(adapter.liveDrafts).toBe(true);
    const second = await collect(adapter.execute(request('r2'), new AbortController().signal));
    expect(second.error).toBeUndefined();
    expect(second.events.filter(event => event.type === 'operation-draft').length).toBeGreaterThan(0);
    await collect(adapter.execute(request('r3'), new AbortController().signal));
    expect(calls).toBe(2);
  });

  it('caches an isolation violation and turns live drafts off', async () => {
    const root = await temp();
    const realHome = await setup(root);
    let calls = 0;
    const adapter = new CodexCliAdapter({
      live: true, extraDisabledFeatures: [], sourceCodexHome: realHome, tempRoot: root, appServerSpawn: happyServer(), executable: await execFixture(root),
      verifyAppServerIsolation: async () => { calls += 1; return false; },
    });
    await collect(adapter.execute(request('r1'), new AbortController().signal));
    expect(adapter.liveDrafts).toBe(false);
    expect(calls).toBe(1);
  });

  it('cancel() is effective during first-run verification', async () => {
    const root = await temp();
    const realHome = await setup(root);
    let spawned = 0;
    const adapter = new CodexCliAdapter({
      live: true, extraDisabledFeatures: [], sourceCodexHome: realHome, tempRoot: root,
      appServerSpawn: () => { spawned += 1; throw new Error('must not start'); },
      verifyAppServerIsolation: () => new Promise<boolean>(() => undefined),
    });
    const running = collect(adapter.execute(request('r_cancel'), new AbortController().signal));
    await new Promise(resolve => setTimeout(resolve, 50));
    await adapter.cancel('r_cancel');
    const { events, error } = await Promise.race([running, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('cancel did not interrupt verification')), 3000))]);
    expect(error).toBeUndefined();
    expect(events.some(event => event.type === 'state' && event.state === 'CANCELLED')).toBe(true);
    expect(spawned).toBe(0);
  });

  it('records a warning when turn/start is rejected and falls back to exec', async () => {
    const root = await temp();
    const realHome = await setup(root);
    const spawn: AppServerSpawn = () => new FakeChild((msg, child) => {
      if (msg.method === 'initialize') child.respond(msg.id, {});
      else if (msg.method === 'thread/start') child.respond(msg.id, { thread: { id: 'thr' } });
      else if (msg.method === 'turn/start') child.send({ id: msg.id, error: { message: 'schema rejected' } });
    });
    const adapter = new CodexCliAdapter({ live: true, extraDisabledFeatures: [], sourceCodexHome: realHome, tempRoot: root, appServerSpawn: spawn, verifyAppServerIsolation: async () => true, executable: await execFixture(root) });
    const { events, error } = await collect(adapter.execute(request(), new AbortController().signal));
    expect(error).toBeUndefined();
    const warn = events.find(event => event.type === 'diagnostic' && event.diagnostic.code === 'codex.live_unavailable');
    expect(warn && warn.type === 'diagnostic' && warn.diagnostic.severity).toBe('warning');
    expect(events.some(event => event.type === 'response')).toBe(true);
  });

  it('waits for the child to exit before syncing, so a token written while it shuts down is kept', async () => {
    const root = await temp();
    const realHome = await setup(root);
    const spawn: AppServerSpawn = (_c, _a, options) => {
      const child = happyServer()(_c, _a, options) as FakeChild;
      child.onKill = async () => {
        await new Promise(resolve => setTimeout(resolve, 150));
        await writeFile(join(options.env.CODEX_HOME!, 'auth.json'), JSON.stringify({ tokens: { refresh_token: 'written-on-exit' } }));
      };
      return child;
    };
    const adapter = new CodexCliAdapter({ live: true, extraDisabledFeatures: [], sourceCodexHome: realHome, tempRoot: root, appServerSpawn: spawn, verifyAppServerIsolation: async () => true });
    const { error } = await collect(adapter.execute(request(), new AbortController().signal));
    expect(error).toBeUndefined();
    expect(JSON.parse(await readFile(join(realHome, 'auth.json'), 'utf8')).tokens.refresh_token).toBe('written-on-exit');
  });

  it('warns and keeps the real login when both auth copies changed during the run', async () => {
    const root = await temp();
    const realHome = await setup(root);
    const spawn = happyServer(async (_child, env) => {
      await writeFile(join(env.CODEX_HOME!, 'auth.json'), JSON.stringify({ tokens: { refresh_token: 'from-run' } }));
      await writeFile(join(realHome, 'auth.json'), JSON.stringify({ tokens: { refresh_token: 'from-user' } }));
    });
    const adapter = new CodexCliAdapter({ live: true, extraDisabledFeatures: [], sourceCodexHome: realHome, tempRoot: root, appServerSpawn: spawn, verifyAppServerIsolation: async () => true });
    const { events } = await collect(adapter.execute(request(), new AbortController().signal));
    expect(events.some(event => event.type === 'diagnostic' && event.diagnostic.code === 'codex.auth_conflict' && event.diagnostic.severity === 'warning')).toBe(true);
    expect(JSON.parse(await readFile(join(realHome, 'auth.json'), 'utf8')).tokens.refresh_token).toBe('from-user');
  });

  it('disables optional features only when the installed CLI lists them', async () => {
    const root = await temp();
    const realHome = await setup(root);
    const captured: string[][] = [];
    const executable = await execFixture(root, 'printf "hooks stable true\\nbrowser_use stable true\\napps stable true\\n"');
    const adapter = new CodexCliAdapter({ live: true, sourceCodexHome: realHome, tempRoot: root, executable, appServerSpawn: happyServer(undefined, captured), verifyAppServerIsolation: async () => true });
    const { error } = await collect(adapter.execute(request(), new AbortController().signal));
    expect(error).toBeUndefined();
    const flat = captured[0]!.join(' ');
    expect(flat).toContain('--disable hooks');
    expect(flat).toContain('--disable browser_use');
    expect(flat).not.toContain('computer_use');
    expect(flat).not.toContain('tool_suggest');
  });

  it('sends role instructions on thread/start and a role line at the top of the prompt', async () => {
    const root = await temp();
    const realHome = await setup(root);
    let threadParams: Record<string, unknown> | undefined;
    let turnText = '';
    const spawn: AppServerSpawn = () => new FakeChild((msg, child) => {
      if (msg.method === 'initialize') child.respond(msg.id, {});
      else if (msg.method === 'thread/start') { threadParams = msg.params; child.respond(msg.id, { thread: { id: 'thr' } }); }
      else if (msg.method === 'turn/start') {
        turnText = String(((msg.params?.input as Array<{ text: string }>)[0])!.text);
        child.respond(msg.id, { turn: { id: 'turn' } });
        child.notify('item/completed', { item: { type: 'agentMessage', text: good } });
        child.notify('turn/completed', { turn: { id: 'turn', status: 'completed' } });
      }
    });
    const adapter = new CodexCliAdapter({ live: true, extraDisabledFeatures: [], sourceCodexHome: realHome, tempRoot: root, appServerSpawn: spawn, verifyAppServerIsolation: async () => true });
    const { error } = await collect(adapter.execute(request(), new AbortController().signal));
    expect(error).toBeUndefined();
    expect(threadParams).toMatchObject({ sandbox: 'read-only', developerInstructions: CODEX_DEVELOPER_INSTRUCTIONS });
    expect(CODEX_DEVELOPER_INSTRUCTIONS).toMatch(/not asked to write files or run commands/);
    expect(turnText.split('\n')[0]).toMatch(/whole deliverable is the JSON object/);
  });
});
