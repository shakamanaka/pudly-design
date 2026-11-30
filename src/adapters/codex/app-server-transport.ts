import { spawn as nodeSpawn } from "node:child_process";
import { chmod, copyFile, mkdir } from "node:fs/promises";
import { homedir } from "node:os";
import { StringDecoder } from "node:string_decoder";
import { join } from "node:path";

/**
 * JSON-RPC transport for `codex app-server` (stdio, newline-delimited JSON).
 *
 * Protocol types below are hand-written minimal subsets of the bindings produced by
 * `codex app-server generate-ts` for codex-cli 0.166.0 (the app-server protocol is marked
 * experimental, so re-verify after upgrading the CLI). Methods used: initialize, initialized,
 * thread/start, turn/start, turn/interrupt. Notifications used: item/agentMessage/delta,
 * item/completed, thread/tokenUsage/updated, turn/completed, error,
 * mcpServer/startupStatus/updated.
 */

export type TokenBreakdown = {
  totalTokens: number;
  inputTokens: number;
  cachedInputTokens: number;
  cacheWriteInputTokens: number;
  outputTokens: number;
  reasoningOutputTokens: number;
};
export type AppServerUsage = { total: TokenBreakdown; last: TokenBreakdown; modelContextWindow: number | null };

export type TurnEvent =
  | { type: "session"; threadId: string }
  | { type: "delta"; text: string }
  | { type: "usage"; usage: AppServerUsage }
  | { type: "final"; text: string };

export type AppServerErrorCode =
  | "spawn" | "exit" | "protocol" | "rpc" | "turn.failed" | "turn.interrupted"
  | "timeout" | "cancelled" | "output.too_large";

export class AppServerError extends Error {
  readonly code: AppServerErrorCode;
  constructor(message: string, code: AppServerErrorCode) {
    super(message);
    this.name = "AppServerError";
    this.code = code;
  }
}

/** Minimal child-process surface so tests can inject scripted fakes. */
export interface AppServerChild {
  readonly pid?: number | undefined;
  readonly stdin: { write(chunk: string): unknown; end?(): unknown };
  readonly stdout: { on(event: "data", listener: (chunk: Buffer | string) => void): unknown };
  readonly stderr?: { on(event: "data", listener: (chunk: Buffer | string) => void): unknown } | null;
  kill(signal?: NodeJS.Signals): unknown;
  once(event: "error", listener: (error: Error) => void): unknown;
  once(event: "close", listener: (code: number | null) => void): unknown;
}
export type AppServerSpawn = (
  command: string,
  args: string[],
  options: { cwd?: string; env: NodeJS.ProcessEnv; detached: boolean },
) => AppServerChild;

export type AppServerTransportOptions = {
  executable?: string;
  /** Extra args after `app-server` (default: appServerIsolationArgs()). */
  args?: readonly string[];
  /** Isolated CODEX_HOME for the child (see prepareIsolatedCodexHome). */
  codexHome?: string;
  spawn?: AppServerSpawn;
  env?: NodeJS.ProcessEnv;
  maxOutputBytes?: number;
  maxLineBytes?: number;
  killGraceMs?: number;
  interruptGraceMs?: number;
  clientVersion?: string;
  /** Diagnostics hook: sees every server notification (method, params). Must not throw. */
  observe?: (method: string, params: Record<string, unknown>) => void;
};

export type RunTurnOptions = {
  prompt: string;
  schema: unknown;
  model: string;
  effort?: string | undefined;
  cwd: string;
  signal?: AbortSignal | undefined;
  timeoutMs: number;
  /** Sent as thread/start developerInstructions (role framing). */
  developerInstructions?: string | undefined;
};

const DEFAULT_MAX_OUTPUT_BYTES = 1_048_576;
const DEFAULT_MAX_LINE_BYTES = 8_388_608;
const DEFAULT_KILL_GRACE_MS = 1_000;
const DEFAULT_INTERRUPT_GRACE_MS = 500;
const ENV_ALLOWLIST = [
  "PATH", "HOME", "CODEX_HOME", "USERPROFILE", "SYSTEMROOT", "WINDIR", "APPDATA", "LOCALAPPDATA",
  "TMPDIR", "TMP", "TEMP", "LANG", "LC_ALL", "LC_CTYPE", "SSL_CERT_FILE", "NODE_EXTRA_CA_CERTS",
];

/**
 * Args (after `app-server`) approximating `exec --ignore-user-config` isolation. app-server has
 * no --ignore-user-config, and `-c mcp_servers={}` merges instead of replacing (measured:
 * still 11 startup notifications), so MCP/connector sources are cut at their roots: the `apps`
 * and `plugins` features (connectors, bundled plugin MCP servers), and shell/agent tools.
 * User-configured `[mcp_servers.*]` still start from ~/.codex/config.toml unless an isolated
 * CODEX_HOME is used (prepareIsolatedCodexHome); verifyIsolation() reports what actually started.
 */
export function appServerIsolationArgs(extraDisabled: readonly string[] = []): string[] {
  return [
    ...extraDisabled.flatMap((feature) => ["--disable", feature]),
    "--disable", "apps", "--disable", "plugins",
    "--disable", "shell_tool", "--disable", "unified_exec", "--disable", "multi_agent", "--disable", "web_search",
    "-c", 'shell_environment_policy.inherit="none"',
  ];
}

/** Creates `dir` (mode 0700) holding only a copy of auth.json, so no user config/MCP servers load. */
export async function prepareIsolatedCodexHome(dir: string, sourceHome = process.env.CODEX_HOME ?? join(homedir(), ".codex")): Promise<string> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await copyFile(join(sourceHome, "auth.json"), join(dir, "auth.json"));
  await chmod(join(dir, "auth.json"), 0o600);
  return dir;
}

function childEnvironment(options: AppServerTransportOptions): NodeJS.ProcessEnv {
  const source = options.env ?? process.env;
  const env: NodeJS.ProcessEnv = {};
  for (const key of ENV_ALLOWLIST) {
    const value = source[key];
    if (value !== undefined) env[key] = value;
  }
  if (options.codexHome !== undefined) env.CODEX_HOME = options.codexHome;
  return env;
}

function killTree(child: AppServerChild, signal: NodeJS.Signals): void {
  if (process.platform !== "win32" && child.pid) {
    try { process.kill(-child.pid, signal); return; }
    catch { /* group already gone: fall back to the direct child */ }
  }
  try { child.kill(signal); }
  catch { /* exited concurrently */ }
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);

type Session = {
  send(method: string, params: unknown): Promise<unknown>;
  notify(method: string, params?: unknown): void;
  onNotification: ((method: string, params: Json) => void) | undefined;
  /** Fails the session: rejects pending requests and ends the event stream. */
  fail(error: AppServerError): void;
  terminate(): void;
  readonly child: AppServerChild;
  readonly startupMcp: Map<string, string>;
  /** Resolves when the child process has exited (or failed to start). */
  readonly exited: Promise<void>;
  denied: number;
  stderr: string;
  closed: boolean;
};

function openSession(options: AppServerTransportOptions, cwd: string | undefined, onFail: (error: AppServerError) => void): Session {
  const spawnFn: AppServerSpawn = options.spawn ?? ((command, args, spawnOptions) => nodeSpawn(command, args, {
    ...spawnOptions, shell: false, windowsHide: true, stdio: ["pipe", "pipe", "pipe"],
  }) as unknown as AppServerChild);
  const maxLine = options.maxLineBytes ?? DEFAULT_MAX_LINE_BYTES;
  const killGrace = options.killGraceMs ?? DEFAULT_KILL_GRACE_MS;
  const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
  let nextId = 0;
  let buffer = "";
  let killTimer: ReturnType<typeof setTimeout> | undefined;
  let markExited!: () => void;
  const exited = new Promise<void>((resolve) => { markExited = resolve; });
  const decoder = new StringDecoder("utf8");

  let child: AppServerChild;
  try {
    child = spawnFn(options.executable ?? "codex", ["app-server", ...(options.args ?? appServerIsolationArgs())], {
      ...(cwd !== undefined ? { cwd } : {}), env: childEnvironment(options), detached: process.platform !== "win32",
    });
  } catch (error) {
    throw new AppServerError(`Could not start codex app-server: ${error instanceof Error ? error.message : String(error)}`, "spawn");
  }

  const session: Session = {
    child, exited, startupMcp: new Map(), denied: 0, stderr: "", closed: false, onNotification: undefined,
    send(method, params) {
      return new Promise((resolve, reject) => {
        const id = ++nextId;
        pending.set(id, { resolve, reject });
        write({ jsonrpc: "2.0", id, method, params });
      });
    },
    notify(method, params) { write({ jsonrpc: "2.0", method, ...(params !== undefined ? { params } : {}) }); },
    fail(error) {
      for (const entry of pending.values()) entry.reject(error);
      pending.clear();
      onFail(error);
    },
    terminate() {
      if (session.closed) return;
      killTree(child, "SIGTERM");
      killTimer ??= setTimeout(() => { if (!session.closed) killTree(child, "SIGKILL"); }, killGrace);
      killTimer.unref?.();
    },
  };

  function write(message: unknown): void {
    try { child.stdin.write(`${JSON.stringify(message)}\n`); }
    catch { /* a dead child is reported through its close/error events */ }
  }

  function handleLine(line: string): void {
    let message: unknown;
    try { message = JSON.parse(line); }
    catch { return; /* non-JSON noise on stdout is ignored */ }
    if (!isObject(message)) return;
    const { id, method } = message;
    if (typeof method === "string") {
      if (id !== undefined) {
        // Server-initiated request: this transport never grants anything.
        session.denied += 1;
        if (/approval/i.test(method)) write({ jsonrpc: "2.0", id, result: { decision: "denied" } });
        else write({ jsonrpc: "2.0", id, error: { code: -32601, message: "Not supported by this client." } });
        return;
      }
      const params = isObject(message.params) ? message.params : {};
      if (method === "mcpServer/startupStatus/updated" && typeof params.name === "string") {
        session.startupMcp.set(params.name, String(params.status));
      }
      options.observe?.(method, params);
      session.onNotification?.(method, params);
      return;
    }
    if (typeof id === "number") {
      const entry = pending.get(id);
      if (entry === undefined) return;
      pending.delete(id);
      if (message.error !== undefined) {
        const detail = isObject(message.error) && typeof message.error.message === "string" ? message.error.message : "request failed";
        entry.reject(new AppServerError(`codex app-server rejected a request: ${detail}`, "rpc"));
      } else entry.resolve(message.result);
    }
  }

  child.stdout.on("data", (chunk) => {
    buffer += typeof chunk === "string" ? chunk : decoder.write(chunk);
    let index: number;
    while ((index = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, index);
      buffer = buffer.slice(index + 1);
      if (line.trim() !== "") handleLine(line);
    }
    if (buffer.length > maxLine) {
      buffer = "";
      session.fail(new AppServerError("codex app-server emitted an oversized message.", "output.too_large"));
      session.terminate();
    }
  });
  child.stderr?.on("data", (chunk) => {
    if (session.stderr.length < 4096) session.stderr += typeof chunk === "string" ? chunk : chunk.toString("utf8");
  });
  child.once("error", (error) => {
    session.closed = true;
    markExited();
    session.fail(new AppServerError(`Could not run codex app-server: ${error.message}`, "spawn"));
  });
  child.once("close", (code) => {
    session.closed = true;
    markExited();
    if (killTimer !== undefined) clearTimeout(killTimer);
    session.fail(new AppServerError(`codex app-server exited unexpectedly (code ${code ?? "signal"}).${session.stderr ? ` ${session.stderr.slice(0, 300)}` : ""}`, "exit"));
  });
  return session;
}

async function initialize(session: Session, version: string): Promise<void> {
  await session.send("initialize", { clientInfo: { name: "pudly", title: "Pudly", version }, capabilities: null });
  session.notify("initialized");
}

function toUsage(params: Json): AppServerUsage | undefined {
  const usage = params.tokenUsage;
  if (!isObject(usage) || !isObject(usage.total) || !isObject(usage.last)) return undefined;
  const pick = (value: Json): TokenBreakdown => ({
    totalTokens: Number(value.totalTokens ?? 0), inputTokens: Number(value.inputTokens ?? 0),
    cachedInputTokens: Number(value.cachedInputTokens ?? 0), cacheWriteInputTokens: Number(value.cacheWriteInputTokens ?? 0),
    outputTokens: Number(value.outputTokens ?? 0), reasoningOutputTokens: Number(value.reasoningOutputTokens ?? 0),
  });
  return { total: pick(usage.total), last: pick(usage.last), modelContextWindow: typeof usage.modelContextWindow === "number" ? usage.modelContextWindow : null };
}

export function createAppServerTransport(options: AppServerTransportOptions = {}) {
  const maxOutput = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
  const interruptGrace = options.interruptGraceMs ?? DEFAULT_INTERRUPT_GRACE_MS;
  const version = options.clientVersion ?? "0.0.0";

  async function* runTurn(run: RunTurnOptions): AsyncGenerator<TurnEvent, void, undefined> {
    const queue: TurnEvent[] = [];
    let wake: (() => void) | undefined;
    let failure: AppServerError | undefined;
    let finished = false;
    const notifyWaiter = () => { const w = wake; wake = undefined; w?.(); };
    const push = (event: TurnEvent) => { queue.push(event); notifyWaiter(); };
    const end = (error?: AppServerError) => {
      if (finished) return;
      finished = true;
      if (error !== undefined) failure = error;
      notifyWaiter();
    };

    if (run.signal?.aborted) throw new AppServerError("The run was cancelled.", "cancelled");
    const session = openSession(options, run.cwd, (error) => end(error));
    let threadId: string | undefined;
    let turnId: string | undefined;
    let interrupting = false;
    let deltaBytes = 0;
    const deltas: string[] = [];
    let lastAgentMessage: string | undefined;
    let interruptTimer: ReturnType<typeof setTimeout> | undefined;
    let failureDetail: string | undefined;

    // Cancellation and timeout: ask the server to interrupt (best effort), then kill the group.
    const stop = (error: AppServerError) => {
      if (finished) return;
      end(error);
      if (!interrupting && threadId !== undefined && turnId !== undefined) {
        interrupting = true;
        session.send("turn/interrupt", { threadId, turnId }).catch(() => undefined);
        interruptTimer = setTimeout(() => session.terminate(), interruptGrace);
        interruptTimer.unref?.();
      } else session.terminate();
    };
    const timeout = setTimeout(() => stop(new AppServerError("codex app-server exceeded the run time limit.", "timeout")), run.timeoutMs);
    const onAbort = () => stop(new AppServerError("The run was cancelled.", "cancelled"));
    run.signal?.addEventListener("abort", onAbort, { once: true });

    session.onNotification = (method, params) => {
      if (finished) return;
      switch (method) {
        case "turn/started": {
          if (isObject(params.turn) && typeof params.turn.id === "string") turnId ??= params.turn.id;
          return;
        }
        case "item/agentMessage/delta": {
          if (typeof params.delta !== "string") return;
          deltaBytes += Buffer.byteLength(params.delta);
          if (deltaBytes > maxOutput) { stop(new AppServerError("codex produced more output than allowed.", "output.too_large")); return; }
          deltas.push(params.delta);
          push({ type: "delta", text: params.delta });
          return;
        }
        case "item/completed": {
          const item = params.item;
          if (isObject(item) && item.type === "agentMessage" && typeof item.text === "string") lastAgentMessage = item.text;
          return;
        }
        case "thread/tokenUsage/updated": {
          const usage = toUsage(params);
          if (usage !== undefined) push({ type: "usage", usage });
          return;
        }
        case "error": {
          if (params.willRetry === true) return;
          const detail = isObject(params.error) && typeof params.error.message === "string" ? params.error.message : "unknown error";
          failureDetail = detail;
          return;
        }
        case "turn/completed": {
          const turn = isObject(params.turn) ? params.turn : {};
          if (turn.status === "completed") {
            const text = lastAgentMessage ?? deltas.join("");
            if (Buffer.byteLength(text) > maxOutput) { stop(new AppServerError("codex produced more output than allowed.", "output.too_large")); return; }
            push({ type: "final", text });
            end();
          } else if (turn.status === "interrupted") {
            end(new AppServerError("The Codex turn was interrupted.", "turn.interrupted"));
          } else {
            const detail = isObject(turn.error) && typeof turn.error.message === "string" ? turn.error.message : failureDetail ?? "unknown error";
            end(new AppServerError(`Codex reported a failed turn: ${detail}`, "turn.failed"));
          }
          session.terminate();
          return;
        }
      }
    };

    void (async () => {
      await initialize(session, version);
      const thread = await session.send("thread/start", {
        model: run.model, sandbox: "read-only", approvalPolicy: "never", ephemeral: true, cwd: run.cwd,
        ...(run.developerInstructions !== undefined ? { developerInstructions: run.developerInstructions } : {}),
      });
      const id = isObject(thread) && isObject(thread.thread) ? thread.thread.id : undefined;
      if (typeof id !== "string") throw new AppServerError("codex app-server returned no thread id.", "protocol");
      threadId = id;
      push({ type: "session", threadId: id });
      if (finished) return;
      const started = await session.send("turn/start", {
        threadId: id,
        input: [{ type: "text", text: run.prompt, text_elements: [] }],
        outputSchema: run.schema,
        ...(run.effort !== undefined && run.effort !== "default" ? { effort: run.effort } : {}),
      });
      if (isObject(started) && isObject(started.turn) && typeof started.turn.id === "string") turnId ??= started.turn.id;
      if (finished) return;
    })().catch((error: unknown) => {
      session.fail(error instanceof AppServerError ? error : new AppServerError(String(error), "protocol"));
    });

    try {
      for (;;) {
        while (queue.length > 0) yield queue.shift()!;
        if (finished) break;
        await new Promise<void>((resolve) => { wake = resolve; });
      }
      while (queue.length > 0) yield queue.shift()!;
      if (failure !== undefined) throw failure;
    } finally {
      clearTimeout(timeout);
      run.signal?.removeEventListener("abort", onAbort);
      if (!finished) end();
      if (interruptTimer === undefined) session.terminate();
      // Wait (bounded) for the child to exit so callers can safely read files it may still be writing.
      let waitTimer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([session.exited, new Promise<void>((resolve) => { waitTimer = setTimeout(resolve, (options.killGraceMs ?? DEFAULT_KILL_GRACE_MS) + interruptGrace + 500); waitTimer.unref?.(); })]);
      if (waitTimer !== undefined) clearTimeout(waitTimer);
    }
  }

  return { runTurn };
}

export function runTurn(run: RunTurnOptions, options: AppServerTransportOptions = {}): AsyncGenerator<TurnEvent, void, undefined> {
  return createAppServerTransport(options).runTurn(run);
}

export type IsolationReport = {
  mcpServersStarted: string[];
  startupNotifications: number;
  /** True when no MCP server started at all. */
  isolated: boolean;
};

/**
 * Starts the server with the configured args, creates a thread, observes startup notifications
 * for `settleMs`, and reports which MCP servers began starting. Does not start a turn.
 */
export async function verifyIsolation(options: AppServerTransportOptions & { settleMs?: number; cwd?: string; model?: string } = {}): Promise<IsolationReport> {
  let startupNotifications = 0;
  let failed: AppServerError | undefined;
  const session = openSession(options, options.cwd, (error) => { failed = error; });
  const original = session.onNotification;
  session.onNotification = (method, params) => {
    if (method === "mcpServer/startupStatus/updated") startupNotifications += 1;
    original?.(method, params);
  };
  try {
    await initialize(session, options.clientVersion ?? "0.0.0");
    await session.send("thread/start", {
      model: options.model ?? "gpt-6-luna", sandbox: "read-only", approvalPolicy: "never", ephemeral: true, cwd: options.cwd ?? process.cwd(),
    });
    await new Promise((resolve) => setTimeout(resolve, options.settleMs ?? 4000));
    if (failed !== undefined) throw failed;
    const names = [...session.startupMcp.keys()].sort();
    return { mcpServersStarted: names, startupNotifications, isolated: names.length === 0 };
  } finally {
    session.terminate();
    let waitTimer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([session.exited, new Promise<void>((resolve) => { waitTimer = setTimeout(resolve, (options.killGraceMs ?? DEFAULT_KILL_GRACE_MS) + 500); waitTimer.unref?.(); })]);
    if (waitTimer !== undefined) clearTimeout(waitTimer);
  }
}
