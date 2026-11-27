import type { AgentRunRecord, ProviderUsage, RunAttempt, RunState } from '../domain/types';

export const UNAVAILABLE = '—';

export function formatDuration(ms: number | undefined): string {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return UNAVAILABLE;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  const total = Math.round(ms / 1000);
  return `${Math.floor(total / 60)} min ${String(total % 60).padStart(2, '0')} s`;
}

export function formatCount(value: number | undefined): string {
  return value === undefined ? UNAVAILABLE : value.toLocaleString('en-US');
}

export function formatCost(usd: number): string {
  return `$${usd >= 1 ? usd.toFixed(2) : usd.toFixed(4)}`;
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? UNAVAILABLE : date.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'medium' });
}

const stateLabels: Record<RunState, string> = {
  QUEUED: 'Queued', PLANNING: 'Planning', RUNNING: 'Generating', VALIDATING_OPERATIONS: 'Validating', APPLYING: 'Applying',
  RENDERING: 'Rendering', QA: 'Quality checks', SUCCEEDED: 'Succeeded', FAILED: 'Failed', CANCELLED: 'Cancelled', ROLLED_BACK: 'Rolled back',
};
export const stateLabel = (state: RunState) => stateLabels[state] ?? state;

/** Run-level label: a failed run that still committed a revision is "Saved with issues", not "Failed". */
export function runOutcomeLabel(run: Pick<AgentRunRecord, 'state' | 'committedRevision'>): string {
  return run.state === 'FAILED' && run.committedRevision !== undefined ? 'Saved with issues' : stateLabel(run.state);
}

/** Provider format-retry text without internal tool markup, cut on a word boundary. */
export function cleanRetryMessage(message: string, max = 320): string {
  const text = message.replace(/<\/?[a-z_]+>?/gi, ' ').replace(/<\/?[a-z_]*$/i, '').replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${cut.slice(0, space > max * 0.6 ? space : max)}…`;
}

export function runDurationMs(run: Pick<AgentRunRecord, 'startedAt' | 'finishedAt'>): number | undefined {
  if (!run.finishedAt) return undefined;
  const ms = Date.parse(run.finishedAt) - Date.parse(run.startedAt);
  return Number.isFinite(ms) && ms >= 0 ? ms : undefined;
}

/** Durations between consecutive phase transitions; the last phase ends at finishedAt when known. */
export function phaseDurations(attempt: Pick<RunAttempt, 'phases' | 'finishedAt'>): { state: RunState; ms: number | undefined }[] {
  return attempt.phases.map((phase, index) => {
    const end = attempt.phases[index + 1]?.at ?? attempt.finishedAt;
    const ms = end ? Date.parse(end) - Date.parse(phase.at) : undefined;
    return { state: phase.state, ms: ms !== undefined && Number.isFinite(ms) && ms >= 0 ? ms : undefined };
  });
}

/** Input includes cache reads and writes. A total exists only when at least one attempt reported usage. */
export function summedTokens(attempts: RunAttempt[] | undefined): { input?: number; output?: number } | undefined {
  let input: number | undefined;
  let output: number | undefined;
  for (const attempt of attempts ?? []) {
    const usage: ProviderUsage | undefined = attempt.telemetry?.usage;
    if (!usage) continue;
    const parts = [usage.inputTokens, usage.cachedInputTokens, usage.cacheWriteInputTokens].filter((value): value is number => value !== undefined);
    if (parts.length > 0) input = (input ?? 0) + parts.reduce((sum, value) => sum + value, 0);
    if (usage.outputTokens !== undefined) output = (output ?? 0) + usage.outputTokens;
  }
  return input === undefined && output === undefined ? undefined : { ...(input !== undefined ? { input } : {}), ...(output !== undefined ? { output } : {}) };
}

export function reportedCost(attempts: RunAttempt[] | undefined): number | undefined {
  const costs = (attempts ?? []).map((attempt) => attempt.telemetry?.costUsd).filter((value): value is number => value !== undefined);
  return costs.length > 0 ? costs.reduce((sum, value) => sum + value, 0) : undefined;
}
