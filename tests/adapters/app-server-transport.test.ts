import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import {
  appServerIsolationArgs,
  AppServerError,
  createAppServerTransport,
  verifyIsolation,
  type AppServerChild,
  type AppServerSpawn,
  type TurnEvent,
} from '../../src/adapters/codex/app-server-transport';

type Msg = { id?: number; method?: string; params?: Record<string, unknown>; result?: unknown; error?: unknown };

class FakeChild extends EventEmitter implements AppServerChild {
  pid = undefined;
  written: Msg[] = [];
  killed: string[] = [];
  private out = new EventEmitter();
  stdout = { on: (e: 'data', l: (c: string) => void) => this.out.on(e, l) };
  stderr = null;
  stdin = {
    write: (chunk: string) => {
      for (const line of chunk.split('\n').filter(Boolean)) {
        const msg = JSON.parse(line) as Msg;
        this.written.push(msg);
        queueMicrotask(() => this.handler(msg, this));
      }
    },
  };
  constructor(private handler: (msg: Msg, child: FakeChild) => void) { super(); }
  emitLine(value: unknown, split = false) {
    const text = `${JSON.stringify(value)}\n`;
    if (!split) return void this.out.emit('data', text);
    const mid = Math.floor(text.length / 2);
    this.out.emit('data', text.slice(0, mid));
    this.out.emit('data', text.slice(mid));
  }
  respond(id: number | undefined, result: unknown) { this.emitLine({ id, result }); }
  notify(method: string, params: Record<string, unknown>) { this.emitLine({ method, params }); }
  kill(signal?: NodeJS.Signals) { this.killed.push(signal ?? 'SIGTERM'); queueMicrotask(() => this.emit('close', null)); }
}

function harness(onTurn: (child: FakeChild, params: Record<string, unknown>) => void, extra?: (msg: Msg, child: FakeChild) => void) {
  const children: FakeChild[] = [];
  const spawn: AppServerSpawn = () => {
    const child = new FakeChild((msg, c) => {
      extra?.(msg, c);
      switch (msg.method) {
        case 'initialize': c.respond(msg.id, { userAgent: 'fake' }); break;
        case 'thread/start': c.respond(msg.id, { thread: { id: 'thr-1' } }); break;
        case 'turn/start':
          c.respond(msg.id, { turn: { id: 'turn-1', status: 'inProgress' } });
          onTurn(c, msg.params ?? {});
          break;
        case 'turn/interrupt': c.respond(msg.id, {}); break;
      }
    });
    children.push(child);
    return child;
  };
  return { spawn, children };
}

const baseRun = { prompt: 'p', schema: { type: 'object' }, model: 'm', effort: 'low', cwd: '/tmp', timeoutMs: 5000 };
async function collect(iter: AsyncIterable<TurnEvent>) {
  const events: TurnEvent[] = [];
  try { for await (const e of iter) events.push(e); return { events, error: undefined as unknown }; }
  catch (error) { return { events, error }; }
}
const usageParams = { threadId: 'thr-1', turnId: 'turn-1', tokenUsage: {
  total: { totalTokens: 30, inputTokens: 10, cachedInputTokens: 4, cacheWriteInputTokens: 0, outputTokens: 20, reasoningOutputTokens: 5 },
  last: { totalTokens: 30, inputTokens: 10, cachedInputTokens: 4, cacheWriteInputTokens: 0, outputTokens: 20, reasoningOutputTokens: 5 },
  modelContextWindow: 1000 } };
const completed = (status: string, extra: Record<string, unknown> = {}) => ({ threadId: 'thr-1', turn: { id: 'turn-1', status, items: [], error: null, ...extra } });

describe('app-server transport', () => {
  it('streams deltas, usage and the final agent message after the handshake', async () => {
    const { spawn, children } = harness((c) => {
      c.notify('turn/started', { threadId: 'thr-1', turn: { id: 'turn-1' } });
      c.emitLine({ method: 'item/agentMessage/delta', params: { threadId: 'thr-1', turnId: 'turn-1', itemId: 'i', delta: '{"operations":' } }, true);
      c.notify('item/agentMessage/delta', { threadId: 'thr-1', turnId: 'turn-1', itemId: 'i', delta: '[]}' });
      c.notify('thread/tokenUsage/updated', usageParams);
      c.notify('item/completed', { threadId: 'thr-1', turnId: 'turn-1', item: { type: 'agentMessage', id: 'i', text: '{"operations":[]}' } });
      c.notify('turn/completed', completed('completed'));
    });
    const { events, error } = await collect(createAppServerTransport({ spawn }).runTurn(baseRun));
    expect(error).toBeUndefined();
    expect(events.map((e) => e.type)).toEqual(['session', 'delta', 'delta', 'usage', 'final']);
    expect(events[0]).toEqual({ type: 'session', threadId: 'thr-1' });
    expect(events.filter((e) => e.type === 'delta').map((e) => (e as { text: string }).text).join('')).toBe('{"operations":[]}');
    expect(events[3]).toMatchObject({ usage: { total: { outputTokens: 20, reasoningOutputTokens: 5 }, modelContextWindow: 1000 } });
    expect(events[4]).toEqual({ type: 'final', text: '{"operations":[]}' });
    const sent = children[0]!.written;
    expect(sent.map((m) => m.method)).toEqual(['initialize', 'initialized', 'thread/start', 'turn/start']);
    expect(sent[2]!.params).toMatchObject({ model: 'm', sandbox: 'read-only', approvalPolicy: 'never', ephemeral: true, cwd: '/tmp' });
    expect(sent[3]!.params).toMatchObject({ threadId: 'thr-1', outputSchema: { type: 'object' }, effort: 'low', input: [{ type: 'text', text: 'p', text_elements: [] }] });
    expect(children[0]!.killed.length).toBeGreaterThan(0);
  });

  it('falls back to joined deltas when no agent message item arrives', async () => {
    const { spawn } = harness((c) => {
      c.notify('item/agentMessage/delta', { delta: 'ab' });
      c.notify('item/agentMessage/delta', { delta: 'cd' });
      c.notify('turn/completed', completed('completed'));
    });
    const { events } = await collect(createAppServerTransport({ spawn }).runTurn(baseRun));
    expect(events.at(-1)).toEqual({ type: 'final', text: 'abcd' });
  });

  it('denies every server-initiated request', async () => {
    const { spawn, children } = harness((c) => {
      c.emitLine({ id: 900, method: 'item/commandExecution/requestApproval', params: { command: 'rm -rf /' } });
      c.emitLine({ id: 901, method: 'mcpServer/elicitation/request', params: {} });
      c.emitLine({ id: 902, method: 'item/tool/call', params: {} });
      c.notify('turn/completed', completed('completed'));
    });
    await collect(createAppServerTransport({ spawn }).runTurn(baseRun));
    const replies = children[0]!.written.filter((m) => m.id !== undefined && m.method === undefined && m.id >= 900);
    expect(replies).toHaveLength(3);
    expect(replies[0]!.result).toEqual({ decision: 'denied' });
    expect(replies[1]!.error).toBeDefined();
    expect(replies[2]!.error).toBeDefined();
    expect(replies.some((r) => JSON.stringify(r).includes('accept'))).toBe(false);
  });

  it('maps a failed turn to a typed error, ignoring retryable errors', async () => {
    const { spawn } = harness((c) => {
      c.notify('error', { error: { message: 'transient' }, willRetry: true });
      c.notify('error', { error: { message: 'quota exceeded' }, willRetry: false });
      c.notify('turn/completed', completed('failed'));
    });
    const { error } = await collect(createAppServerTransport({ spawn }).runTurn(baseRun));
    expect(error).toBeInstanceOf(AppServerError);
    expect((error as AppServerError).code).toBe('turn.failed');
    expect((error as AppServerError).message).toContain('quota exceeded');
  });

  it('reports an rpc rejection', async () => {
    const children: FakeChild[] = [];
    const spawn: AppServerSpawn = () => {
      const child = new FakeChild((msg, c) => { if (msg.method === 'initialize') c.emitLine({ id: msg.id, error: { code: -1, message: 'nope' } }); });
      children.push(child);
      return child;
    };
    const { error } = await collect(createAppServerTransport({ spawn }).runTurn(baseRun));
    expect((error as AppServerError).code).toBe('rpc');
  });

  it('reports an unexpected process exit', async () => {
    const { spawn } = harness((c) => { c.emit('close', 3); });
    const { error } = await collect(createAppServerTransport({ spawn }).runTurn(baseRun));
    expect((error as AppServerError).code).toBe('exit');
  });

  it('cancels: sends turn/interrupt, then kills the process', async () => {
    const controller = new AbortController();
    const { spawn, children } = harness((c) => {
      c.notify('turn/started', { threadId: 'thr-1', turn: { id: 'turn-1' } });
      c.notify('item/agentMessage/delta', { delta: 'x' });
      setTimeout(() => controller.abort(), 5);
    });
    const { events, error } = await collect(createAppServerTransport({ spawn, interruptGraceMs: 20 }).runTurn({ ...baseRun, signal: controller.signal }));
    expect((error as AppServerError).code).toBe('cancelled');
    expect(events.some((e) => e.type === 'delta')).toBe(true);
    expect(children[0]!.written.some((m) => m.method === 'turn/interrupt' && (m.params as { turnId: string }).turnId === 'turn-1')).toBe(true);
    await new Promise((r) => setTimeout(r, 60));
    expect(children[0]!.killed).toContain('SIGTERM');
  });

  it('rejects immediately when already aborted, without spawning', async () => {
    const controller = new AbortController();
    controller.abort();
    const { spawn, children } = harness(() => undefined);
    const { error } = await collect(createAppServerTransport({ spawn }).runTurn({ ...baseRun, signal: controller.signal }));
    expect((error as AppServerError).code).toBe('cancelled');
    expect(children).toHaveLength(0);
  });

  it('times out and kills the process', async () => {
    const { spawn, children } = harness(() => undefined);
    const { error } = await collect(createAppServerTransport({ spawn, interruptGraceMs: 10 }).runTurn({ ...baseRun, timeoutMs: 30 }));
    expect((error as AppServerError).code).toBe('timeout');
    await new Promise((r) => setTimeout(r, 50));
    expect(children[0]!.killed.length).toBeGreaterThan(0);
  });

  it('stops when output exceeds the cap', async () => {
    const { spawn, children } = harness((c) => {
      c.notify('item/agentMessage/delta', { delta: 'a'.repeat(60) });
      c.notify('item/agentMessage/delta', { delta: 'b'.repeat(60) });
      c.notify('turn/completed', completed('completed'));
    });
    const { events, error } = await collect(createAppServerTransport({ spawn, maxOutputBytes: 100, interruptGraceMs: 10 }).runTurn(baseRun));
    expect((error as AppServerError).code).toBe('output.too_large');
    expect(events.filter((e) => e.type === 'final')).toHaveLength(0);
    await new Promise((r) => setTimeout(r, 30));
    expect(children[0]!.killed.length).toBeGreaterThan(0);
  });

  it('spawns with isolation args and an allowlisted environment', async () => {
    let seen: { args: string[]; env: NodeJS.ProcessEnv } | undefined;
    const spawn: AppServerSpawn = (_c, args, options) => {
      seen = { args, env: options.env };
      return new FakeChild((msg, c) => { if (msg.method === 'initialize') c.emit('close', 0); });
    };
    await collect(createAppServerTransport({ spawn, env: { PATH: '/bin', OPENAI_API_KEY: 'secret' }, codexHome: '/iso' }).runTurn(baseRun));
    expect(seen!.args.slice(0, 1)).toEqual(['app-server']);
    expect(seen!.args.join(' ')).toContain('--disable apps --disable plugins');
    expect(seen!.args.join(' ')).toContain('--disable shell_tool');
    expect(seen!.env.OPENAI_API_KEY).toBeUndefined();
    expect(seen!.env.CODEX_HOME).toBe('/iso');
  });
});

describe('verifyIsolation', () => {
  it('reports MCP servers that started', async () => {
    const { spawn } = harness(() => undefined, (msg, c) => {
      if (msg.method === 'thread/start') {
        c.notify('mcpServer/startupStatus/updated', { name: 'a', status: 'starting' });
        c.notify('mcpServer/startupStatus/updated', { name: 'a', status: 'ready' });
        c.notify('mcpServer/startupStatus/updated', { name: 'b', status: 'failed' });
      }
    });
    const report = await verifyIsolation({ spawn, settleMs: 5 });
    expect(report).toEqual({ mcpServersStarted: ['a', 'b'], startupNotifications: 3, isolated: false });
  });

  it('reports isolated when nothing started', async () => {
    const { spawn, children } = harness(() => undefined);
    const report = await verifyIsolation({ spawn, settleMs: 5 });
    expect(report.isolated).toBe(true);
    expect(report.startupNotifications).toBe(0);
    expect(children[0]!.killed.length).toBeGreaterThan(0);
  });

  it('exports isolation args disabling shell, agents and web search', () => {
    const joined = appServerIsolationArgs().join(' ');
    for (const feature of ['shell_tool', 'unified_exec', 'multi_agent', 'web_search', 'apps', 'plugins']) expect(joined).toContain(`--disable ${feature}`);
    expect(joined).toContain('shell_environment_policy.inherit="none"');
  });
});
