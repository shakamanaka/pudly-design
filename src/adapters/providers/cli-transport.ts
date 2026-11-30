import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { setTimeout as delay } from 'node:timers/promises';
import { MAX_PROVIDER_OUTPUT_BYTES, ProviderAdapterError } from './shared.js';

/** Generous safety bound on total streamed-only bytes (partial-message envelopes). */
export const MAX_STREAMED_BYTES = 32 * 1024 * 1024;
export type CliTransportOptions = { timeoutMs?: number; maxOutputBytes?: number; maxStreamedBytes?: number; killGraceMs?: number; allowNonzeroExit?: boolean };
export type CliProcessHandle = { child?: ChildProcessWithoutNullStreams; cancelRequested: boolean };
export type CliTransportResult = { stdout: string; exitCode: number | null };

export async function runCliTransport(input: {
  executable: string;
  args: string[];
  prompt: string;
  env: NodeJS.ProcessEnv;
  cwd?: string;
  signal: AbortSignal;
  handle: CliProcessHandle;
  options?: CliTransportOptions;
  /**
   * Sees every complete stdout line as it arrives (e.g. for live drafts). Returning true marks the line as
   * streamed-only: it is not retained in `stdout` and does not count against the output cap (it counts
   * against `maxStreamedBytes`). Must not throw.
   */
  onLine?: (line: string) => boolean;
}): Promise<CliTransportResult | null> {
  const timeoutMs = input.options?.timeoutMs ?? 300_000;
  const maxOutputBytes = input.options?.maxOutputBytes ?? MAX_PROVIDER_OUTPUT_BYTES;
  const killGraceMs = input.options?.killGraceMs ?? 1_000;
  if (input.signal.aborted) { input.handle.cancelRequested = true; return null; }
  let stdout = '';
  let outputBytes = 0;
  let processError: Error | undefined;
  let timedOut = false;
  let exitCode: number | null = null;
  let stderrBytes = 0;
  const child = spawn(input.executable, input.args, {
    cwd: input.cwd,
    env: input.env,
    shell: false,
    windowsHide: true,
    detached: process.platform !== 'win32',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  input.handle.child = child;
  // Keep the group id independently of the child object's close state. The
  // parent can exit on SIGTERM while a descendant in its process group stays
  // alive; that group still needs the scheduled SIGKILL.
  const processGroupId = process.platform !== 'win32' ? child.pid : undefined;
  const kill = (signal: NodeJS.Signals) => {
    if (processGroupId) {
      try { process.kill(-processGroupId, signal); } catch { /* The process group already exited. */ }
    } else child.kill(signal);
  };
  const terminate = () => {
    kill('SIGTERM');
    void delay(killGraceMs).then(() => kill('SIGKILL'));
  };
  const onAbort = () => { input.handle.cancelRequested = true; terminate(); };
  input.signal.addEventListener('abort', onAbort, { once: true });
  const timeout = setTimeout(() => { timedOut = true; terminate(); }, timeoutMs);
  child.once('error', error => { processError = error; });
  child.once('close', code => { exitCode = code; });
  const decoder = new StringDecoder('utf8');
  const maxStreamedBytes = input.options?.maxStreamedBytes ?? MAX_STREAMED_BYTES;
  let streamedBytes = 0;
  let partial = '';
  const overOutput = () => { processError = new ProviderAdapterError('Provider output exceeded the configured size limit.', 'agent.output_too_large'); terminate(); };
  const handleLine = (line: string, terminated: boolean) => {
    let consumed = false;
    try { consumed = input.onLine?.(line) === true; } catch { /* observers never fail the run */ }
    const bytes = Buffer.byteLength(line, 'utf8') + 1;
    if (consumed) {
      streamedBytes += bytes;
      if (streamedBytes > maxStreamedBytes) overOutput();
      return;
    }
    outputBytes += bytes;
    if (outputBytes + stderrBytes > maxOutputBytes) { overOutput(); return; }
    stdout += terminated ? `${line}\n` : line;
  };
  const feed = (text: string) => {
    partial += text;
    let at: number;
    while ((at = partial.indexOf('\n')) >= 0) {
      const raw = partial.slice(0, at);
      partial = partial.slice(at + 1);
      handleLine(raw.endsWith('\r') ? raw.slice(0, -1) : raw, true);
    }
  };
  child.stdout.on('data', (chunk: Buffer) => { feed(decoder.write(chunk)); });
  child.stdout.on('end', () => { feed(decoder.end()); if (partial) { const rest = partial; partial = ''; handleLine(rest, false); } });
  child.stderr.on('data', (chunk: Buffer) => {
    stderrBytes += chunk.byteLength;
    if (outputBytes + stderrBytes > maxOutputBytes) { processError = new ProviderAdapterError('Provider output exceeded the configured size limit.', 'agent.output_too_large'); terminate(); }
  });
  child.stdin.on('error', error => { if ((error as NodeJS.ErrnoException).code !== 'EPIPE') processError = error; });
  child.stdin.end(input.prompt, 'utf8');
  try {
    await new Promise<void>(resolve => child.once('close', () => resolve()));
    if (input.handle.cancelRequested || input.signal.aborted) return null;
    if (timedOut) throw new ProviderAdapterError('The provider exceeded the run time limit.', 'agent.timeout');
    if (processError instanceof ProviderAdapterError) throw processError;
    if (processError) throw new ProviderAdapterError('The provider CLI could not be started or its process failed.', 'agent.process_error');
    if (exitCode !== 0 && !input.options?.allowNonzeroExit) throw new ProviderAdapterError('The provider CLI exited unsuccessfully. Check its authentication and model selection.', 'provider.cli_failed');
    return { stdout, exitCode };
  } finally {
    clearTimeout(timeout);
    input.signal.removeEventListener('abort', onAbort);
    delete input.handle.child;
  }
}

export function killCliHandle(handle: CliProcessHandle, graceMs = 1_000): void {
  const child = handle.child;
  if (!child) { handle.cancelRequested = true; return; }
  handle.cancelRequested = true;
  const kill = (signal: NodeJS.Signals) => {
    if (process.platform !== 'win32' && child.pid) { try { process.kill(-child.pid, signal); } catch { /* Already exited. */ } }
    else child.kill(signal);
  };
  kill('SIGTERM');
  void delay(graceMs).then(() => kill('SIGKILL'));
}
